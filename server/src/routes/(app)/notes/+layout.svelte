<script lang="ts">
	import { MessageSquare, Paperclip, Plus, Search } from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import KindMark from '#lib/components/KindMark.svelte';
	import NewNote from '#lib/components/NewNote.svelte';
	import Select from '#lib/components/Select.svelte';
	import StatusMark from '#lib/components/StatusMark.svelte';
	import Time from '#lib/components/Time.svelte';
	import { kindLabel, kinds, statuses, statusLabel } from '#lib/objects.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	const reading = $derived(page.params.id !== undefined);
	const filtered = $derived(
		Boolean(data.filter.project || data.filter.kind || data.filter.search || data.filter.device)
	);
	let writing = $state(false);
	let searchTimer: ReturnType<typeof setTimeout>;

	/** The current address with some filters changed. */
	function withFilter(changes: Record<string, string>, path = page.url.pathname) {
		const query = new URLSearchParams(page.url.search);
		for (const [key, value] of Object.entries(changes)) {
			if (value) query.set(key, value);
			else query.delete(key);
		}
		return `${path}${query.size ? `?${query}` : ''}`;
	}

	const apply = (changes: Record<string, string>) =>
		goto(withFilter(changes, '/notes'), { reset: false, replace: true });

	const tabs = $derived([
		...statuses.map((status) => ({
			value: status as string,
			label: statusLabel[status],
			count: data.counts[status]
		})),
		{ value: 'all', label: 'All', count: null }
	]);
</script>

<div class={['panes', { reading }]}>
	<section class="pane list-pane" aria-label="Notes">
		<div class="filters" hidden={!data.projects.length}>
			<div class="line">
				<nav aria-label="Status">
					{#each tabs as tab (tab.value)}
						<a
							href={withFilter({ status: tab.value === 'open' ? '' : tab.value }, '/notes')}
							aria-current={data.filter.status === tab.value ? 'page' : undefined}
							data-sveltekit-replacestate
						>
							{tab.label}
							{#if tab.count}<span class="count">{tab.count}</span>{/if}
						</a>
					{/each}
				</nav>
			</div>
			<div class="line">
				<Select
					label="Project"
					value={data.filter.project ?? ''}
					items={[
						{ value: '', label: 'All projects' },
						...data.projects.map((project) => ({ value: project.id, label: project.name }))
					]}
					onchange={(project) => apply({ project })}
				/>
				<Select
					label="Kind"
					value={data.filter.kind ?? ''}
					items={[
						{ value: '', label: 'Any kind' },
						...kinds.map((kind) => ({ value: kind as string, label: kindLabel[kind] }))
					]}
					onchange={(kind) => apply({ kind })}
				/>
				<button
					class="button icon new"
					aria-label="New note"
					title="New note"
					disabled={!data.projects.length}
					onclick={() => (writing = true)}
				>
					<Plus size={18} />
				</button>
			</div>
			<label class="search">
				<Search size={16} />
				<span class="visually-hidden">Search notes and comments</span>
				<input
					type="search"
					placeholder="Search notes and comments"
					value={data.filter.search ?? ''}
					oninput={({ currentTarget }) => {
						clearTimeout(searchTimer);
						searchTimer = setTimeout(() => apply({ search: currentTarget.value.trim() }), 250);
					}}
				/>
			</label>
		</div>

		{#if data.notes.length}
			<ol>
				{#each data.notes as note (note.id)}
					<li>
						<a
							href={withFilter({}, `/notes/${note.id}`)}
							aria-current={String(page.params.id) === String(note.id) ? 'page' : undefined}
						>
							<span class="margin"><KindMark kind={note.kind} /></span>
							<span class="text">
								<span class="title">{note.title}</span>
								<span class="meta">
									{#if data.filter.status === 'all'}<StatusMark status={note.status} />{/if}
									<span class="where">{note.projectName}</span>
									<Time value={note.createdAt} />
									{#if note.comments}
										<span class="tally" title="{note.comments} comments">
											<MessageSquare size={14} />{note.comments}
										</span>
									{/if}
									{#if note.attachments}
										<span class="tally" title="{note.attachments} files">
											<Paperclip size={14} />{note.attachments}
										</span>
									{/if}
								</span>
							</span>
							{#if note.screenshot}
								<img src={note.screenshot} alt="" loading="lazy" />
							{/if}
						</a>
					</li>
				{/each}
			</ol>
		{:else}
			<div class="empty">
				{#if !data.projects.length}
					<h2>Set up your first app</h2>
					<p>Notes arrive from your own apps. Create a project for one, then connect a device.</p>
					<a class="button primary" href="/projects">Create a project</a>
				{:else if filtered}
					<p>No notes match these filters.</p>
					<a class="button" href="/notes">Clear filters</a>
				{:else if data.filter.status === 'open'}
					<p>Nothing open. Notes you send from your apps show up here.</p>
				{:else}
					<p>No notes here yet.</p>
				{/if}
			</div>
		{/if}
	</section>

	<main class="pane note-pane">{@render children()}</main>
</div>

<NewNote bind:open={writing} projects={data.projects} project={data.filter.project} />

<style>
	.filters:not([hidden]) {
		display: grid;
		gap: 0.6rem;
		padding: 0.25rem 1.25rem 0.9rem;
		border-bottom: 1px solid var(--line);
	}

	.line {
		display: flex;
		gap: 0.5rem;
		min-width: 0;
	}

	.line > :global(.select) {
		flex: 1;
	}

	.line > .new {
		flex: none;
	}

	nav {
		display: flex;
		gap: 1.1rem;
		overflow-x: auto;
		scrollbar-width: none;
	}

	nav a {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		min-height: 2.75rem;
		color: var(--graphite);
		text-decoration: none;
		white-space: nowrap;
	}

	nav a[aria-current] {
		color: var(--ink);
		font-weight: 700;
	}

	.count {
		font-size: var(--small);
		font-variant-numeric: tabular-nums;
	}

	.search {
		position: relative;
		display: block;
	}

	.search > :global(svg) {
		position: absolute;
		top: 50%;
		left: 0.75rem;
		translate: 0 -50%;
		color: var(--graphite);
		pointer-events: none;
	}

	.search input {
		padding-left: 2.25rem;
	}

	/* Each note sits beside a ruled margin that holds its mark, like a marked-up proof. */
	li a {
		display: grid;
		grid-template-columns: 3rem minmax(0, 1fr) auto;
		color: inherit;
		text-decoration: none;
	}

	li a:hover {
		background: var(--sheet);
	}

	li a:focus-visible {
		outline-offset: -2px;
	}

	li a[aria-current] {
		background: var(--blue-wash);
	}

	.margin {
		display: flex;
		justify-content: center;
		padding-top: 0.8rem;
		border-right: 1px solid var(--line);
	}

	.text {
		display: grid;
		align-content: start;
		gap: 0.15rem;
		padding: 0.7rem 1rem 0.8rem 0.85rem;
	}

	.title {
		display: -webkit-box;
		overflow: hidden;
		overflow-wrap: anywhere;
		font-weight: 600;
		line-height: 1.35;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}

	.meta {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		color: var(--graphite);
		font-size: var(--small);
	}

	.where {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.tally {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
	}

	li img {
		width: 3.25rem;
		height: 3.25rem;
		margin: 0.7rem 1.25rem 0.7rem 0;
		border: 1px solid var(--line);
		border-radius: 4px;
		object-fit: cover;
		object-position: top;
	}

	.empty {
		display: grid;
		gap: 0.75rem;
		justify-items: start;
		padding: 2rem 1.25rem;
	}

	.note-pane {
		display: none;
	}

	.reading .list-pane {
		display: none;
	}

	.reading .note-pane {
		display: block;
	}

	@media (min-width: 60rem) {
		.panes {
			display: grid;
			grid-template-columns: 25rem minmax(0, 1fr);
			height: calc(100dvh - var(--header));
		}

		.pane,
		.reading .pane {
			display: block;
			overflow-y: auto;
		}

		.list-pane {
			border-right: 1px solid var(--line);
		}

		.filters {
			position: sticky;
			top: 0;
			z-index: 1;
			background: var(--paper);
		}
	}
</style>
