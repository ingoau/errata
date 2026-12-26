<script lang="ts">
	import { ArrowLeft, Ellipsis } from '@lucide/svelte';
	import { DropdownMenu, ToggleGroup } from 'bits-ui';
	import { goto, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { api, declare, messageOf, uploadAll } from '#lib/api.ts';
	import Attachments from '#lib/components/Attachments.svelte';
	import Confirm from '#lib/components/Confirm.svelte';
	import FileInput from '#lib/components/FileInput.svelte';
	import KindMark from '#lib/components/KindMark.svelte';
	import Logs from '#lib/components/Logs.svelte';
	import StatusMark from '#lib/components/StatusMark.svelte';
	import Time from '#lib/components/Time.svelte';
	import {
		statuses,
		statusLabel,
		type Comment,
		type Status,
		type StatusChange
	} from '#lib/objects.ts';
	import { sendOnEnter, shortcuts } from '#lib/shortcuts.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const note = $derived(data.note);
	const back = $derived(`/notes${page.url.search}`);
	const rest = $derived(note.body.trim().slice(note.title.length).trim());

	const facts = $derived(
		[
			['App version', note.context.appVersion],
			['Git commit', note.context.commit],
			['Screen', note.context.screen],
			...Object.entries(note.context.device ?? {})
		].filter((fact): fact is [string, string] => Boolean(fact[1]))
	);

	type Entry = { at: number } & (
		| { type: 'comment'; comment: Comment }
		| { type: 'status'; change: StatusChange }
	);
	const timeline = $derived(
		[
			...note.comments.map((comment): Entry => ({ type: 'comment', at: comment.createdAt, comment })),
			...note.statusChanges.map((change): Entry => ({ type: 'status', at: change.createdAt, change }))
		].sort((a, b) => a.at - b.at)
	);

	let problem = $state('');
	let deleting = $state(false);
	let commentToDelete = $state<string | null>(null);

	let commentField: HTMLTextAreaElement;
	let body = $state('');
	let files = $state<File[]>([]);
	let sending = $state(false);
	let commentProblem = $state('');

	async function setStatus(status: Status) {
		problem = '';
		try {
			await api('PATCH', `notes/${note.id}`, { status });
		} catch (error) {
			problem = messageOf(error);
		}
		await refreshAll();
	}

	async function addComment(event: SubmitEvent) {
		event.preventDefault();
		sending = true;
		commentProblem = '';
		try {
			const attachments = declare(files);
			await api('POST', `notes/${note.id}/comments`, {
				id: crypto.randomUUID(),
				body,
				attachments
			});
			// The comment exists from here on, so do not offer to send the same text again.
			const uploads = files;
			body = '';
			files = [];
			await uploadAll(uploads, attachments);
		} catch (error) {
			commentProblem = messageOf(error);
		} finally {
			sending = false;
			await refreshAll();
		}
	}
</script>

<svelte:head><title>#{note.id} {note.title} – Errata</title></svelte:head>

<svelte:window
	onkeydown={shortcuts({
		Enter: () => commentField.focus(),
		1: () => setStatus('open'),
		2: () => setStatus('in_progress'),
		3: () => setStatus('done')
	})}
/>

<article>
	<div class="bar">
		<a class="button quiet icon back" href={back} aria-label="Back to notes"><ArrowLeft size={20} /></a>
		<ToggleGroup.Root
			class="status"
			type="single"
			aria-label="Status"
			bind:value={() => note.status, (status) => status && setStatus(status as Status)}
		>
			{#each statuses as status, index (status)}
				<ToggleGroup.Item value={status} title="{statusLabel[status]} ({index + 1})">
					<StatusMark {status} />
					{statusLabel[status]}
				</ToggleGroup.Item>
			{/each}
		</ToggleGroup.Root>
		{#if note.canDelete}
			<DropdownMenu.Root>
				<DropdownMenu.Trigger class="button quiet icon" aria-label="More actions">
					<Ellipsis size={20} />
				</DropdownMenu.Trigger>
				<DropdownMenu.Portal>
					<DropdownMenu.Content class="menu fade" sideOffset={4} align="end">
						<DropdownMenu.Item class="menu-item danger" onSelect={() => (deleting = true)}>
							Delete note
						</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Portal>
			</DropdownMenu.Root>
		{/if}
	</div>
	{#if problem}<p class="error" role="alert">{problem}</p>{/if}

	<header>
		<span class="mark"><KindMark kind={note.kind} size={28} /></span>
		<div>
			<h1>{note.title}</h1>
			<p class="muted">
				#{note.id} in {note.projectName}, <Time value={note.createdAt} /> by {note.author}{note.device
					? ` on ${note.device}`
					: ''}
			</p>
		</div>
	</header>

	{#if rest}<p class="body">{rest}</p>{/if}

	<Attachments files={note.attachments} />

	{#if facts.length}
		<section>
			<h2>Context</h2>
			<dl>
				{#each facts as [label, value], index (index)}
					<div>
						<dt>{label}</dt>
						<dd>
							{#if /^https?:\/\//.test(value)}
								<a href={value} target="_blank" rel="noreferrer">{value}</a>
							{:else if label === 'Git commit'}
								<code>{value}</code>
							{:else}
								{value}
							{/if}
						</dd>
					</div>
				{/each}
			</dl>
		</section>
	{/if}

	{#if note.data !== null}
		<section>
			<h2>App data</h2>
			<pre>{JSON.stringify(note.data, null, 2)}</pre>
		</section>
	{/if}

	{#if note.logs.length}
		<section>
			<h2>Logs</h2>
			<Logs lines={note.logs} until={note.createdAt} />
		</section>
	{/if}

	<section>
		<h2>Comments</h2>
		<ol class="timeline">
			{#each timeline as entry, index (entry.type === 'comment' ? entry.comment.id : index)}
				{#if entry.type === 'comment'}
					<li>
						<div class="byline">
							<strong>{entry.comment.author}</strong>
							<span class="muted small"><Time value={entry.comment.createdAt} /></span>
							{#if entry.comment.mine}
								<button
									class="link small"
									onclick={() => (commentToDelete = entry.comment.id)}
									aria-label="Delete comment"
								>
									Delete
								</button>
							{/if}
						</div>
						{#if entry.comment.body}<p class="body">{entry.comment.body}</p>{/if}
						<Attachments files={entry.comment.attachments} />
					</li>
				{:else}
					<li class="change muted small">
						<StatusMark status={entry.change.to} />
						<span>
							{entry.change.author} marked this {statusLabel[entry.change.to].toLowerCase()},
							<Time value={entry.change.createdAt} />
						</span>
					</li>
				{/if}
			{/each}
		</ol>
		<form onsubmit={addComment}>
			<label class="visually-hidden" for="comment">Add a comment</label>
			<textarea
				id="comment"
				rows="3"
				placeholder="Add a comment"
				bind:this={commentField}
				bind:value={body}
				onkeydown={sendOnEnter}
			></textarea>
			{#if commentProblem}<p class="error" role="alert">{commentProblem}</p>{/if}
			<div class="row">
				<button class="button primary" disabled={sending || (!body.trim() && !files.length)}>
					{sending ? 'Sending…' : 'Comment'}
				</button>
				<FileInput bind:files />
			</div>
		</form>
	</section>
</article>

<Confirm
	bind:open={deleting}
	title="Delete note #{note.id}?"
	description="Its comments, logs and attachments will be permanently deleted."
	action="Delete note"
	onconfirm={async () => {
		await api('DELETE', `notes/${note.id}`);
		await goto(back);
		await refreshAll();
	}}
/>
<Confirm
	bind:open={() => commentToDelete !== null, (open) => !open && (commentToDelete = null)}
	title="Delete comment?"
	description="This comment and its attachments will be permanently deleted."
	action="Delete comment"
	onconfirm={async () => {
		await api('DELETE', `comments/${commentToDelete}`);
		await refreshAll();
	}}
/>

<style>
	article {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1.5rem;
		padding: 0 1.25rem 4rem;
	}

	article > :global(:not(.bar)) {
		max-width: 47rem;
	}

	.bar {
		position: sticky;
		top: 0;
		z-index: 2;
		display: flex;
		align-items: center;
		gap: 0.5rem;
		height: var(--bar);
		padding: 0 1.25rem;
		margin: 0 -1.25rem;
		background: var(--paper);
	}

	.bar > .back {
		margin-left: -0.75rem;
	}

	.bar > :global(:last-child:not(.status)) {
		margin-left: auto;
		margin-right: -0.75rem;
	}

	.bar :global(.status) {
		display: flex;
		padding: 3px;
		border: 1px solid var(--line);
		border-radius: 10px;
	}

	.bar :global(.status button) {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		min-height: 2.25rem;
		padding: 0 0.75rem;
		border: 0;
		border-radius: 7px;
		background: none;
		color: var(--graphite);
		font-size: 0.875rem;
		white-space: nowrap;
		cursor: pointer;
	}

	.bar :global(.status button[data-state='on']) {
		background: var(--raised);
		color: var(--ink);
		font-weight: 500;
	}

	header {
		display: flex;
		gap: 0.75rem;
	}

	header p {
		font-size: 0.875rem;
	}

	header h1 {
		margin-bottom: 0.35rem;
		overflow-wrap: anywhere;
	}

	.mark {
		padding-top: 0.15rem;
	}

	.body {
		max-width: 42rem;
		font-size: 1rem;
		overflow-wrap: anywhere;
		white-space: pre-wrap;
	}

	section > h2 {
		margin-bottom: 0.6rem;
	}

	dl > div {
		display: grid;
		grid-template-columns: minmax(6rem, 26%) minmax(0, 1fr);
		gap: 1rem;
		padding: 0.3rem 0;
	}

	dt {
		color: var(--graphite);
	}

	dd {
		overflow-wrap: anywhere;
	}

	pre {
		max-height: 24rem;
		padding: 0.75rem 0.9rem;
		overflow: auto;
		border-radius: 8px;
		background: var(--sheet);
	}

	.timeline {
		display: grid;
		gap: 1.4rem;
		margin-bottom: 1.5rem;
	}

	.timeline:empty {
		display: none;
	}

	.timeline li:not(.change) {
		display: grid;
		gap: 0.3rem;
	}

	.byline {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 0.75rem;
	}

	.change {
		display: flex;
		align-items: center;
		gap: 0.6rem;
	}

	.link {
		padding: 0;
		border: 0;
		background: none;
		color: var(--graphite);
		text-decoration: underline;
		cursor: pointer;
	}

	form {
		display: grid;
		gap: 0.6rem;
	}

	@media (max-width: 26rem) {
		.bar :global(.status button) {
			padding: 0 0.55rem;
		}
	}

	@media (min-width: 60rem) {
		article {
			padding-inline: 2.5rem;
		}

		.bar {
			padding-inline: 2.5rem;
			margin-inline: -2.5rem;
		}

		.bar > .back {
			display: none;
		}

		.bar :global(.status button) {
			min-height: 2rem;
		}
	}
</style>
