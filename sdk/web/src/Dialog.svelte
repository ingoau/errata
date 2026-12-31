<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { deviceInfo, type Capture } from './dialog.ts';
	import { discard, flush, lookUp, sameDestination, SendError, uuid } from './send.ts';
	import * as store from './store.ts';
	import type { QueuedFile, QueuedNote } from './types.ts';

	let { capture, onclosed }: { capture: Capture; onclosed: () => void } = $props();

	const kinds = [
		['bug', 'Bug'],
		['idea', 'Idea'],
		['other', 'Other']
	];

	const when = { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' } as const;

	let dialog: HTMLDialogElement;
	let view = $state<'connect' | 'write' | 'pending' | 'sending' | 'sent' | 'saved'>(
		store.readConnection() ? 'write' : 'connect'
	);
	const titles = { connect: 'Connect to Errata', write: 'New note', pending: 'Pending notes' };
	let target = $state.raw(store.readTarget());
	/** Notes from before that still have to be sent. */
	let pending = $state.raw<QueuedNote[]>([]);
	/** The pending note that is deleted if its button is pressed once more. */
	let deleting = $state('');
	let problem = $state('');
	/** Sending failed because the connection code no longer works, so retrying will not help. */
	let disconnected = $state(false);
	let busy = $state(false);
	/** This note’s place in the queue, so we can tell whether a retry sent it. */
	let saved = $state('');

	let code = $state('');

	let kind = $state('bug');
	let showShortcuts = $state(false);
	let body = $state(store.readDraft());
	let files = $state<QueuedFile[]>([]);
	let dragging = $state(false);
	let closing = $state(false);

	function updateShortcuts(event: KeyboardEvent) {
		showShortcuts = view === 'write' && event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey;
	}

	function switchKind(event: KeyboardEvent) {
		updateShortcuts(event);
		if (!showShortcuts || closing || event.isComposing || event.defaultPrevented) return;
		if (event.target !== document.body && !event.composedPath().includes(dialog)) return;

		const index = event.code === 'KeyF'
			? (kinds.findIndex(([value]) => value === kind) + 1) % kinds.length
			: kinds.findIndex((_, i) => event.code === `Digit${i + 1}`);
		if (index === -1) return;

		event.preventDefault();
		event.stopPropagation();
		if (!event.repeat) kind = kinds[index][0];
	}

	onMount(() => {
		dialog.showModal();
		addFiles(capture.attachments);
		void loadPending();
		if (view === 'write') void checkConnection();

	});

	/** Closes the form once it has shrunk away, or at once for people who prefer less motion. */
	async function close() {
		if (closing) return;
		closing = true;
		await tick();
		const animations = dialog?.getAnimations() ?? [];
		// Animations stand still in a hidden tab, so do not wait for them forever.
		await Promise.race([
			Promise.allSettled(animations.map(({ finished }) => finished)),
			new Promise((resolve) => setTimeout(resolve, 300))
		]);
		// Pressing Escape twice makes the browser close it by itself, and then it is already gone.
		dialog?.close();
	}

	/** Runs alongside writing, so that a revoked code is noticed before the note is sent. */
	async function checkConnection() {
		const connection = store.readConnection();
		if (!connection) return;
		try {
			const checked = await lookUp(connection);
			if (target && sameDestination(target, checked) && store.readConnection()?.token === connection.token) {
				target = checked;
				store.saveConnection(connection, checked);
			}
		} catch (error) {
			if (error instanceof SendError && error.disconnected) {
				problem = 'This browser was disconnected from Errata. You can still write your note, then connect again.';
			}
		}
	}

	async function loadPending() {
		const notes = await store.queuedNotes().catch(() => []);
		pending = notes.sort((a, b) => a.note.createdAt - b.note.createdAt);
	}

	function show(next: 'connect' | 'write' | 'pending') {
		view = next;
		problem = '';
		disconnected = false;
		deleting = '';
		void loadPending();
	}

	const savedHere = (notes: number) =>
		`Saved in this browser. ${
			disconnected
				? `Connect again to send ${notes === 1 ? 'it' : 'them'}.`
				: 'Errata retries when connected to the original server, project and account.'
		}`;

	function failed(error: unknown) {
		problem = error instanceof Error ? error.message : String(error);
		disconnected = error instanceof SendError && error.disconnected;
	}

	async function sendPending() {
		problem = '';
		busy = true;
		try {
			await flush();
		} catch (error) {
			failed(error);
		}
		await loadPending();
		busy = false;
	}

	async function remove(id: string) {
		if (deleting !== id) {
			deleting = id;
			return;
		}
		await discard(id);
		await loadPending();
	}

	async function connect(event: SubmitEvent) {
		event.preventDefault();
		problem = '';
		const connection = store.parseCode(code);
		if (!connection) {
			problem = 'Invalid connection code. It should look like https://…/connect#ed_…';
			return;
		}
		busy = true;
		try {
			target = await lookUp(connection);
			store.saveConnection(connection, target);
			code = '';
			if (saved) await deliver();
			else {
				view = 'write';
				if (pending.length) flush().catch(() => {}).then(loadPending);
			}
		} catch (error) {
			problem = error instanceof Error ? error.message : String(error);
		} finally {
			busy = false;
		}
	}

	function addFiles(list: Iterable<File>) {
		const limit = target?.maxAttachmentBytes ?? Infinity;
		const added = [...list];
		const tooBig = added.filter((file) => file.size > limit);
		problem = tooBig.length
			? `${tooBig.map((file) => file.name).join(', ')} ${tooBig.length === 1 ? 'exceeds' : 'exceed'} the ${Math.round(limit / 1048576)} MB limit.`
			: '';
		for (const blob of added) {
			if (blob.size <= limit) files.push({ blob, name: blob.name, shared: false });
		}
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		problem = '';
		if (!target) return;
		if (files.some((file) => file.blob.size > target!.maxAttachmentBytes)) {
			problem = 'Remove files over the project size limit before sending.';
			return;
		}
		const { app, createdAt, screen } = capture;
		const id = uuid();
		busy = true;
		try {
			// Saved first and sent second, so that nothing is lost if sending goes wrong.
			await store.putNote({
				id,
				target: {
					server: target.server,
					projectId: target.projectId,
					project: target.project,
					userId: target.userId
				},
				files: $state.snapshot(files),
				note: {
					kind,
					body,
					createdAt,
					context: {
						appVersion: app.version,
						commit: app.commit,
						screen,
						device: deviceInfo()
					}
				}
			});
		} catch (error) {
			problem = `Could not save the note in this browser. Keep this open and try again. (${error})`;
			return;
		} finally {
			busy = false;
		}
		saved = id;
		store.saveDraft('');
		await deliver();
	}

	async function deliver() {
		view = 'sending';
		problem = '';
		try {
			await flush();
		} catch (error) {
			// The problem may have been with an older note.
			if (await store.hasNote(saved)) {
				failed(error);
				view = 'saved';
				return;
			}
		}
		if (await store.hasNote(saved)) {
			problem = 'Connect to the original server, project and account to send this note.';
			disconnected = true;
			view = 'saved';
			return;
		}
		view = 'sent';
		setTimeout(close, 1200);
	}
</script>

<!-- Focus can fall back to the body when a focused attachment is removed.
     Capture also sees keys inside the dialog before the SDK stops them bubbling to the app. -->
<svelte:window
	onkeydowncapture={switchKind}
	onkeyupcapture={updateShortcuts}
	onblur={() => (showShortcuts = false)}
/>

<dialog
	bind:this={dialog}
	class={{ dragging, closing }}
	aria-labelledby="title"
	onclose={onclosed}
	oncancel={(event) => {
		// Closing the file picker without choosing anything is also a cancel event.
		if (event.target !== event.currentTarget) return;
		event.preventDefault();
		void close();
	}}
	ondragover={(event) => {
		event.preventDefault();
		dragging = view === 'write';
	}}
	ondragleave={() => (dragging = false)}
	ondrop={(event) => {
		event.preventDefault();
		dragging = false;
		if (view === 'write') addFiles(event.dataTransfer?.files ?? []);
	}}
>
	<header>
		<h1 id="title">{view in titles ? titles[view as keyof typeof titles] : 'Your note'}</h1>
		{#if view === 'write' && pending.length}
			<button type="button" class="link" onclick={() => show('pending')}>
				{pending.length} pending<i> {pending.length === 1 ? 'note' : 'notes'}</i>
			</button>
		{/if}
		<button type="button" class="close" aria-label="Close" onclick={close}>
			<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
				<path d="M6 6l12 12M18 6L6 18" />
			</svg>
		</button>
	</header>

	{#if view === 'connect'}
		<form onsubmit={connect}>
			<p>Open this app’s project in Errata, add a device, and paste the connection code.</p>
			<label>
				<span>Connection code</span>
				<!-- svelte-ignore a11y_autofocus (this is a modal dialog) -->
				<input
					required
					autofocus
					autocomplete="off"
					spellcheck="false"
					placeholder="https://…/connect#ed_…"
					bind:value={code}
				/>
			</label>
			{#if pending.length}
				<p class="quiet">
					{pending.length === 1 ? '1 pending note' : `${pending.length} pending notes`} can only be sent to the original server, project and account.
				</p>
			{/if}
			{#if problem}<p class="problem" role="alert">{problem}</p>{/if}
			<footer>
				{#if target && !saved}
					<button type="button" onclick={() => show('write')}>Cancel</button>
				{/if}
				<button class="primary" disabled={busy}>{busy ? 'Connecting…' : 'Connect'}</button>
			</footer>
		</form>
	{:else if view === 'write'}
		<form
			onsubmit={submit}
			onpaste={(event) => event.clipboardData?.files.length && addFiles(event.clipboardData.files)}
		>
			<div class="kinds" role="radiogroup" aria-label="Kind">
				{#each kinds as [value, label], i (value)}
					<label>
						<input type="radio" name="kind" {value} bind:group={kind} aria-keyshortcuts={`Alt+Shift+${i + 1}`} />
						<span>{label}{#if showShortcuts}<kbd aria-hidden="true">{i + 1}</kbd>{/if}</span>
					</label>
				{/each}
			</div>
			<!-- svelte-ignore a11y_autofocus (this is a modal dialog) -->
			<textarea
				required
				autofocus
				rows="4"
				maxlength="100000"
				aria-label="Note"
				placeholder="Describe the bug or idea"
				bind:value={body}
				oninput={() => store.saveDraft(body)}
				onkeydown={(event) => {
					if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
						event.currentTarget.form?.requestSubmit();
					}
				}}
			></textarea>

			{#if files.length}
				<ul>
					{#each files as file (file)}
						<li>
							<span>{file.name}</span>
							<label class="check">
								<input type="checkbox" bind:checked={file.shared} aria-label="Share {file.name} with project" />
								Share with project
							</label>
							<button type="button" class="link" onclick={() => (files = files.filter((other) => other !== file))}>
								Remove<i> {file.name}</i>
							</button>
						</li>
					{/each}
				</ul>
			{/if}

			{#if problem}<p class="problem" role="alert">{problem}</p>{/if}
			<footer>
				<label class="button">
					Attach files
					<input
						type="file"
						multiple
						onchange={({ currentTarget }) => {
							addFiles(currentTarget.files ?? []);
							currentTarget.value = '';
						}}
					/>
				</label>
				<button class="primary" disabled={busy}>Send note</button>
			</footer>
			<p class="quiet">
				{target ? `Goes to ${target.project} as ${target.device}.` : 'Connected to Errata.'}
				<button type="button" class="link" aria-label="Change connection" onclick={() => show('connect')}>Change</button>
			</p>
		</form>
	{:else if view === 'pending'}
		<div class="result">
			<p>
				{pending.length ? savedHere(pending.length) : 'No pending notes.'}
			</p>
			<ul class="pending">
				{#each pending as { id, note, files, target: destination } (id)}
					<li>
						<div>
							<span>{note.body.trim().split('\n')[0]}</span>
							<span class="quiet">
								{new Date(note.createdAt).toLocaleString([], when)}{#if files.length},
									{files.length} {files.length === 1 ? 'attachment' : 'attachments'}{/if}
							</span>
							<span class="quiet">{destination.project} · {destination.server}</span>
						</div>
						<button
							type="button"
							class={['link', { danger: deleting === id }]}
							aria-label="{deleting === id ? 'Confirm delete' : 'Delete'} {note.body.trim().split('\n')[0]}"
							onclick={() => remove(id)}
						>
							{deleting === id ? 'Confirm delete' : 'Delete'}
						</button>
					</li>
				{/each}
			</ul>
			{#if problem}<p class="problem" role="alert">{problem}</p>{/if}
			<footer>
				<button type="button" onclick={() => show('write')}>Back</button>
				{#if pending.length && (disconnected || !pending.some((item) => target && sameDestination(item.target, target)))}
					<button type="button" class="primary" onclick={() => show('connect')}>Connect again</button>
				{:else if pending.length}
					<button type="button" class="primary" disabled={busy} onclick={sendPending}>
						{busy ? 'Sending…' : 'Send now'}
					</button>
				{/if}
			</footer>
		</div>
	{:else}
		<div class="result" role="status">
			{#if view === 'sending'}
				<p>Sending… You can close this. It will finish in the background.</p>
			{:else if view === 'sent'}
				<p class="sent">
					<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path pathLength="1" d="M5 13l4.500 4.500L19 7.500" /></svg>
					Sent
				</p>
			{:else}
				<p>{savedHere(1)}</p>
				<p class="problem">{problem}</p>
				<footer>
					<button type="button" class={{ primary: disconnected }} onclick={() => show('connect')}>Connect again</button>
					<button type="button" class={{ primary: !disconnected }} onclick={close}>Close</button>
				</footer>
			{/if}
		</div>
	{/if}
</dialog>

<style>
	:host {
		all: initial;
	}

	dialog {
		--paper: light-dark(#ffffff, #1a1a1c);
		--raised: light-dark(#e9e9e6, #38383d);
		--line: light-dark(#d8d8d4, #36363b);
		--ink: light-dark(#1c1c1e, #fafaf8);
		--graphite: light-dark(#65656b, #a9a9af);
		--accent: #e0322a;
		--on-accent: #ffffff;
		--red: light-dark(#c4261d, #ff8078);
		--rim: light-dark(transparent, #36363b); /* The shadow is lost on dark pages. */
		--shift: 0 0.5rem;

		box-sizing: border-box;
		width: 100%;
		max-width: 28rem;
		max-height: calc(100dvh - 1.5rem);
		padding: 1rem 1.25rem 1.25rem;
		overflow-y: auto;
		border: 1px solid var(--rim);
		border-radius: 14px;
		background: var(--paper);
		box-shadow: 0 12px 48px rgb(0 0 0 / 0.3);
		color: var(--ink);
		color-scheme: light dark;
		font: 400 16px/1.45 system-ui, sans-serif;
	}

	dialog::backdrop {
		background: rgb(0 0 0 / 0.5);
	}

	@media (prefers-reduced-motion: no-preference) {
		dialog {
			animation: grow 0.24s cubic-bezier(0.25, 0.8, 0.3, 1);
		}

		dialog::backdrop {
			animation: appear 0.24s ease-out;
		}

		dialog.closing {
			animation: shrink 0.13s ease-in forwards;
		}

		dialog.closing::backdrop {
			animation: vanish 0.13s ease-in forwards;
		}

		button,
		.button,
		.kinds span {
			transition:
				background-color 0.12s,
				color 0.12s,
				opacity 0.12s,
				scale 0.12s;
		}

		button:active:not(:disabled, .link),
		.button:active,
		.kinds label:active span {
			scale: 0.96;
		}

		/* Still counts as pressed at the very edge, which has just moved inwards. */
		button:active::after,
		.button:active::after {
			position: absolute;
			inset: calc(-3% - 1px);
			content: '';
		}

		/* The tick is written, rather than just being there. */
		.sent path {
			stroke-dasharray: 1;
			animation: write 0.3s 0.05s ease-out backwards;
		}
	}

	@keyframes grow {
		from {
			opacity: 0;
			scale: 0.92;
			translate: var(--shift);
		}
	}

	@keyframes shrink {
		to {
			opacity: 0;
			scale: 0.92;
			translate: var(--shift);
		}
	}

	@keyframes appear {
		from {
			opacity: 0;
		}
	}

	@keyframes vanish {
		to {
			opacity: 0;
		}
	}

	@keyframes write {
		from {
			stroke-dashoffset: 1;
		}
	}

	dialog.dragging {
		outline: 3px dashed var(--ink);
		outline-offset: -8px;
	}

	header,
	footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.6rem;
	}

	header {
		margin-bottom: 0.6rem;
	}

	h1,
	p,
	ul {
		padding: 0;
		margin: 0;
	}

	h1 {
		margin-right: auto;
		font-size: 1.125rem;
		font-weight: 600;
	}

	form,
	.result {
		display: grid;
		gap: 0.85rem;
	}

	footer {
		flex-wrap: wrap;
	}

	footer > .primary {
		margin-left: auto;
	}

	button,
	input,
	textarea {
		box-sizing: border-box;
		color: inherit;
		font: inherit;
	}

	button,
	.button {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: 2.75rem;
		padding: 0 1rem;
		border: 1px solid var(--line);
		border-radius: 8px;
		background: none;
		font-weight: 500;
		cursor: pointer;
	}

	button:hover,
	.button:hover {
		background: color-mix(in oklab, transparent, var(--ink) 7%);
	}

	.primary {
		border-color: transparent;
		background: var(--accent);
		color: var(--on-accent);
	}

	.primary:hover {
		background: color-mix(in oklab, var(--accent), black 12%);
	}

	button:disabled {
		opacity: 0.55;
		cursor: default;
	}

	.close {
		width: 2.75rem;
		padding: 0;
		margin: -0.35rem -0.75rem -0.35rem 0;
		border-color: transparent;
	}

	svg {
		fill: none;
		stroke: currentColor;
		stroke-linecap: round;
		stroke-linejoin: round;
		stroke-width: 2.25;
	}

	:focus-visible,
	.button:focus-within,
	.kinds label:focus-within {
		outline: 2px solid var(--ink);
		outline-offset: 2px;
	}

	input:not([type]):focus-visible,
	textarea:focus-visible {
		outline-offset: -1px;
	}

	form > label:not(.check) {
		display: grid;
		gap: 0.3rem;
		font-weight: 600;
	}

	input:not([type]),
	textarea {
		width: 100%;
		min-height: 2.75rem;
		padding: 0.55rem 0.75rem;
		border: 1px solid var(--line);
		border-radius: 8px;
		background: none;
		font-weight: 400;
		resize: vertical;
	}

	textarea {
		display: block;
		max-height: 40dvh;
		field-sizing: content;
		min-height: 6.5rem;
	}

	::placeholder {
		color: var(--graphite);
		opacity: 1;
	}

	input[type='file'],
	.kinds input,
	i {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}

	.kinds {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		padding: 3px;
		border: 1px solid var(--line);
		border-radius: 10px;
	}

	.kinds label {
		position: relative;
		border-radius: 7px;
		cursor: pointer;
	}

	.kinds span {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.375rem;
		min-height: 2.375rem;
		border-radius: 7px;
		color: var(--graphite);
	}

	.kinds kbd {
		border: 1px solid currentColor;
		border-radius: 4px;
		padding: 0 0.25rem;
		font: 500 0.75rem/1.3 system-ui, sans-serif;
	}

	.kinds input:checked + span {
		background: var(--raised);
		color: var(--ink);
		font-weight: 600;
	}

	/* High contrast modes take the shade away. */
	@media (forced-colors: active) {
		.kinds input:checked + span {
			border: 2px solid Highlight;
		}
	}

	.check {
		display: grid;
		grid-template-columns: auto 1fr;
		align-items: center;
		gap: 0.5rem 0.6rem;
		min-height: 1.75rem;
		cursor: pointer;
	}

	.check input {
		width: 1.125rem;
		height: 1.125rem;
		margin: 0;
		accent-color: var(--accent);
	}

	ul {
		list-style: none;
	}

	li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
	}

	.pending {
		display: grid;
		gap: 0.6rem;
	}

	li div {
		display: grid;
		min-width: 0;
	}

	li span {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.pending span {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		overflow-wrap: anywhere;
		white-space: normal;
	}

	.link {
		flex: none;
		min-height: 2rem;
		padding: 0;
		border: 0;
		font-weight: 400;
		text-decoration: underline;
		text-underline-offset: 0.25em;
	}

	button.link:hover {
		background: none;
	}

	.quiet {
		color: var(--graphite);
		font-size: 0.875rem;
	}

	.problem,
	.danger {
		color: var(--red);
	}

	.sent {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-weight: 600;
	}

	@media (max-width: 30rem) {
		dialog {
			--shift: 0 2.5rem;

			max-width: 100%;
			padding-bottom: calc(1.25rem + env(safe-area-inset-bottom));
			margin: auto 0 0;
			border-width: 1px 0 0;
			border-radius: 14px 14px 0 0;
			transform-origin: bottom;
		}
	}
</style>
