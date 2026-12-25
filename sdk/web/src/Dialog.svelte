<script lang="ts">
	import { onMount } from 'svelte';
	import { deviceInfo, type Capture } from './dialog.ts';
	import { flush, lookUp, SendError } from './send.ts';
	import * as store from './store.ts';

	let { capture, onclosed }: { capture: Capture; onclosed: () => void } = $props();

	const kinds = [
		['bug', 'Bug'],
		['idea', 'Idea'],
		['other', 'Other']
	];
	const imageType = /^image\//;

	let dialog: HTMLDialogElement;
	let view = $state<'connect' | 'write' | 'sending' | 'sent' | 'saved'>(
		store.readConnection() ? 'write' : 'connect'
	);
	let target = $state.raw(store.readTarget());
	let waiting = $state(0);
	let problem = $state('');
	let busy = $state(false);

	let code = $state('');

	let kind = $state('bug');
	let body = $state(store.readDraft());
	let withScreenshot = $state(true);
	let withLogs = $state(true);
	let files = $state.raw<File[]>([]);
	let dragging = $state(false);

	// svelte-ignore state_referenced_locally (the capture never changes while the form is open)
	const screenshotUrl = capture.screenshot && URL.createObjectURL(capture.screenshot);

	onMount(() => {
		dialog.showModal();
		store.countNotes().then(
			(count) => (waiting = count),
			() => {}
		);
		if (view === 'write') void checkConnection();
		return () => screenshotUrl && URL.revokeObjectURL(screenshotUrl);
	});

	/** Runs alongside writing, so that a revoked code is noticed before the note is sent. */
	async function checkConnection() {
		const connection = store.readConnection();
		if (!connection) return;
		try {
			target = await lookUp(connection);
			store.saveConnection(connection, target);
		} catch (error) {
			if (error instanceof SendError && error.disconnected) {
				problem = 'This browser was disconnected from Errata. You can still write your note, then connect again.';
			}
		}
	}

	async function connect(event: SubmitEvent) {
		event.preventDefault();
		problem = '';
		const connection = store.parseCode(code);
		if (!connection) {
			problem = 'That is not a connection code. It looks like https://…/connect#ed_…';
			return;
		}
		busy = true;
		try {
			target = await lookUp(connection);
			store.saveConnection(connection, target);
			code = '';
			view = 'write';
			if (waiting) {
				void flush().then(
					() => (waiting = 0),
					() => {}
				);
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
			? `${tooBig.map((file) => file.name).join(', ')} is larger than the ${Math.round(limit / 1048576)} MB limit`
			: '';
		files = [...files, ...added.filter((file) => file.size <= limit)];
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		problem = '';
		const { app, logs, createdAt, data, screen, screenshot } = capture;
		const chosen: { id: string; blob: Blob; name: string; kind: 'screenshot' | 'file' }[] = files.map(
			(file) => ({ id: uuid(), blob: file, name: file.name, kind: 'file' })
		);
		if (screenshot && withScreenshot) {
			const extension = screenshot.type.split('/')[1] ?? 'png';
			chosen.unshift({
				id: uuid(),
				blob: screenshot,
				name: `screenshot.${extension}`,
				kind: 'screenshot'
			});
		}
		const id = uuid();
		busy = true;
		try {
			// Saved first and sent second, so that nothing is lost if sending goes wrong.
			await store.putNote({
				id,
				created: false,
				files: chosen.map(({ id, blob }) => ({ id, blob })),
				note: {
					id,
					kind,
					body,
					createdAt,
					context: {
						appVersion: app.version,
						commit: app.commit,
						screen,
						device: deviceInfo()
					},
					data,
					logs: withLogs ? logs : [],
					attachments: chosen.map(({ id, blob, name, kind }) => ({
						id,
						kind,
						name,
						type: blob.type || 'application/octet-stream',
						size: blob.size
					}))
				}
			});
		} catch (error) {
			problem = `This browser could not save the note, so keep this open and try again. ${error}`;
			return;
		} finally {
			busy = false;
		}
		store.saveDraft('');
		view = 'sending';
		try {
			await flush();
			view = 'sent';
			setTimeout(() => dialog?.close(), 1200);
		} catch (error) {
			problem = error instanceof Error ? error.message : String(error);
			view = 'saved';
		}
	}

	/** crypto.randomUUID only exists on HTTPS pages, and apps under test are often on plain HTTP. */
	function uuid() {
		const bytes = crypto.getRandomValues(new Uint8Array(16));
		bytes[6] = (bytes[6] & 0x0f) | 0x40;
		bytes[8] = (bytes[8] & 0x3f) | 0x80;
		const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
		return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
	}
</script>

<dialog
	bind:this={dialog}
	class={{ dragging }}
	aria-labelledby="title"
	onclose={onclosed}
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
		<h1 id="title">
			{view === 'connect' ? 'Connect to Errata' : view === 'write' ? 'New note' : 'Your note'}
		</h1>
		<button type="button" class="close" aria-label="Close" onclick={() => dialog.close()}>
			<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
				<path d="M6 6l12 12M18 6L6 18" />
			</svg>
		</button>
	</header>

	{#if view === 'connect'}
		<form onsubmit={connect}>
			<p>In Errata, open this app’s project and add a device. Then paste the code it gives you.</p>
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
			{#if waiting}
				<p class="quiet">
					{waiting === 1 ? 'A note is' : `${waiting} notes are`} waiting here and will be sent once you connect.
				</p>
			{/if}
			{#if problem}<p class="problem" role="alert">{problem}</p>{/if}
			<footer>
				<button class="primary" disabled={busy}>{busy ? 'Connecting…' : 'Connect'}</button>
			</footer>
		</form>
	{:else if view === 'write'}
		<form
			onsubmit={submit}
			onpaste={(event) => event.clipboardData?.files.length && addFiles(event.clipboardData.files)}
		>
			<div class="kinds" role="radiogroup" aria-label="Kind">
				{#each kinds as [value, label] (value)}
					<label><input type="radio" name="kind" {value} bind:group={kind} /><span>{label}</span></label>
				{/each}
			</div>
			<!-- svelte-ignore a11y_autofocus (this is a modal dialog) -->
			<textarea
				required
				autofocus
				rows="4"
				aria-label="Note"
				placeholder="What is wrong, or what would be better?"
				bind:value={body}
				oninput={() => store.saveDraft(body)}
				onkeydown={(event) => {
					if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
						event.currentTarget.form?.requestSubmit();
					}
				}}
			></textarea>

			{#if screenshotUrl}
				<label class="check shot">
					<input type="checkbox" bind:checked={withScreenshot} />
					<span>Include screenshot</span>
					<img src={screenshotUrl} alt="Screenshot of the page" class={{ off: !withScreenshot }} />
				</label>
			{/if}
			{#if capture.logs.length}
				<label class="check">
					<input type="checkbox" bind:checked={withLogs} />
					<span>Include {capture.logs.length} log {capture.logs.length === 1 ? 'line' : 'lines'}</span>
				</label>
			{/if}

			{#if files.length}
				<ul>
					{#each files as file (file)}
						<li>
							<span>{file.name}</span>
							<button type="button" onclick={() => (files = files.filter((other) => other !== file))}>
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
				<button type="button" onclick={() => ((view = 'connect'), (problem = ''))}>Change</button>
			</p>
		</form>
	{:else}
		<div class="result" role="status">
			{#if view === 'sending'}
				<p>Sending… You can close this and carry on. It finishes in the background.</p>
			{:else if view === 'sent'}
				<p class="sent">
					<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M5 13l4.500 4.500L19 7.500" /></svg>
					Sent
				</p>
			{:else}
				<p>Your note is saved in this browser and will be sent as soon as that works.</p>
				<p class="problem">{problem}</p>
				<footer>
					<button type="button" onclick={() => ((view = 'connect'), (problem = ''))}>Connect again</button>
					<button type="button" class="primary" onclick={() => dialog.close()}>Close</button>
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
		--paper: light-dark(#ffffff, #14181d);
		--sheet: light-dark(#f2f5f8, #1d232a);
		--line: light-dark(#d0d8e1, #36404c);
		--ink: light-dark(#18212b, #e9eef3);
		--graphite: light-dark(#566473, #9ba8b5);
		--blue: light-dark(#0369a1, #62bdf0);
		--on-blue: light-dark(#ffffff, #06202e);
		--red: light-dark(#c02632, #ff8a8f);

		box-sizing: border-box;
		width: 100%;
		max-width: 28rem;
		max-height: calc(100dvh - 1.5rem);
		padding: 1rem 1.25rem 1.25rem;
		overflow-y: auto;
		border: 0;
		border-radius: 12px;
		background: var(--paper);
		box-shadow: 0 12px 48px rgb(0 0 0 / 0.3);
		color: var(--ink);
		color-scheme: light dark;
		font: 400 16px/1.45 system-ui, sans-serif;
	}

	dialog::backdrop {
		background: rgb(10 16 24 / 0.45);
	}

	dialog.dragging {
		outline: 3px dashed var(--blue);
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
		font-size: 1.125rem;
		font-weight: 700;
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
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: 2.75rem;
		padding: 0 1rem;
		border: 1px solid var(--line);
		border-radius: 6px;
		background: none;
		font-weight: 600;
		cursor: pointer;
	}

	button:hover,
	.button:hover {
		background: var(--sheet);
	}

	.primary {
		border-color: transparent;
		background: var(--blue);
		color: var(--on-blue);
	}

	.primary:hover {
		background: color-mix(in oklab, var(--blue), var(--ink) 14%);
	}

	button:disabled {
		opacity: 0.55;
		cursor: default;
	}

	.close {
		width: 2.75rem;
		padding: 0;
		margin: -0.35rem -0.75rem -0.35rem 0;
		border: 0;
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
		outline: 2px solid var(--blue);
		outline-offset: 2px;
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
		border-radius: 6px;
		background: var(--paper);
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
		border-radius: 8px;
		background: var(--sheet);
	}

	.kinds label {
		position: relative;
		border-radius: 6px;
		cursor: pointer;
	}

	.kinds span {
		display: grid;
		place-items: center;
		min-height: 2.375rem;
		border-radius: 6px;
		color: var(--graphite);
	}

	.kinds input:checked + span {
		background: var(--paper);
		box-shadow: 0 0 0 1px var(--line);
		color: var(--ink);
		font-weight: 600;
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
		accent-color: var(--blue);
	}

	.shot img {
		grid-column: 1 / -1;
		max-width: 100%;
		max-height: 11rem;
		border: 1px solid var(--line);
		border-radius: 6px;
	}

	.shot .off {
		opacity: 0.25;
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

	li span {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	li button,
	.quiet button {
		min-height: 2rem;
		padding: 0;
		border: 0;
		background: none;
		color: var(--blue);
		font-weight: 400;
		text-decoration: underline;
		text-underline-offset: 0.18em;
	}

	.quiet {
		color: var(--graphite);
		font-size: 0.875rem;
	}

	.problem {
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
			max-width: 100%;
			padding-bottom: calc(1.25rem + env(safe-area-inset-bottom));
			margin: auto 0 0;
			border-radius: 14px 14px 0 0;
		}
	}
</style>
