<script lang="ts">
	import { MessageSquare, Paperclip, Plus, Search } from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import KindMark from '#lib/components/KindMark.svelte';
	import NewNote from '#lib/components/NewNote.svelte';
	import Panes from '#lib/components/Panes.svelte';
	import Select from '#lib/components/Select.svelte';
	import StatusMark from '#lib/components/StatusMark.svelte';
	import Time from '#lib/components/Time.svelte';
	import { kindLabel, kinds, statuses, statusLabel } from '#lib/objects.ts';
	import { shortcuts } from '#lib/shortcuts.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	const filtered = $derived(
		Boolean(data.filter.project || data.filter.kind || data.filter.search || data.filter.device)
	);
	let writing = $state(false);
	let searchField = $state<HTMLInputElement>();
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

<svelte:window
	onkeydown={shortcuts({
		n: () => (writing = data.projects.length > 0),
		'/': () => searchField?.select(),
		Escape: () => page.params.id !== undefined && goto(withFilter({}, '/notes'))
	})}
/>

{#snippet side()}
	<section aria-label="Notes">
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
						{ value: '', label: 'All kinds' },
						...kinds.map((kind) => ({ value: kind as string, label: kindLabel[kind] }))
					]}
					onchange={(kind) => apply({ kind })}
				/>
				<button
					class="button primary icon new"
					aria-label="New note"
					title="New note (N)"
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
					bind:this={searchField}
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
			<ol class="rows">
				{#each data.notes as note (note.id)}
					<li>
						<a
							href={withFilter({}, `/notes/${note.id}`)}
							aria-current={String(page.params.id) === String(note.id) ? 'page' : undefined}
						>
							<span class="mark"><KindMark kind={note.kind} /></span>
							<span class="text">
								<span class="title">{note.title}</span>
								<span class="meta">
									{#if data.filter.status === 'all'}<StatusMark status={note.status} />{/if}
									<span class="where">{note.projectName}</span>
									<Time value={note.createdAt} />
									{#if note.comments}
										<span
											class="tally"
											title="{note.comments} {note.comments === 1 ? 'comment' : 'comments'}"
										>
											<MessageSquare size={14} />{note.comments}
										</span>
									{/if}
									{#if note.attachments}
										<span
											class="tally"
											title="{note.attachments} {note.attachments === 1 ? 'attachment' : 'attachments'}"
										>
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
					<h2>Create your first project</h2>
					<p>Create a project for an app, then add a device to start sending notes.</p>
					<a class="button primary" href="/projects">Create project</a>
				{:else if filtered}
					<p>No notes match these filters.</p>
					<a class="button" href="/notes">Clear filters</a>
				{:else if data.filter.status === 'open'}
					<p>No open notes. Notes sent from your apps will appear here.</p>
				{:else}
					<p>No notes yet.</p>
				{/if}
			</div>
		{/if}
	</section>
{/snippet}

<Panes {side} narrow={page.params.id === undefined ? 'side' : 'main'}>{@render children()}</Panes>

<NewNote bind:open={writing} projects={data.projects} project={data.filter.project} />

<style>
	.filters:not([hidden]) {
		display: grid;
		gap: 0.5rem;
		padding: 0 1.25rem 0.875rem;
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
		width: 2.75rem;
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
		font-weight: 600;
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
		left: 0.9rem;
		translate: 0 -50%;
		color: var(--graphite);
		pointer-events: none;
	}

	.search input {
		padding-left: 2.4rem;
	}

	li a {
		grid-template-columns: 1.25rem minmax(0, 1fr) auto;
		gap: 0.75rem;
		scroll-margin-block: 14rem 0.5rem; /* Clear of the filters above the list. */
	}

	.mark {
		display: flex;
		justify-content: center;
		padding-top: 0.15rem;
	}

	.text {
		display: grid;
		align-content: start;
		gap: 0.2rem;
	}

	.title {
		display: -webkit-box;
		overflow: hidden;
		overflow-wrap: anywhere;
		font-weight: 500;
		line-height: 1.4;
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
		border-radius: 7px;
		outline: 1px solid var(--edge);
		outline-offset: -1px;
		object-fit: cover;
		object-position: top;
	}

	.empty {
		display: grid;
		gap: 0.75rem;
		justify-items: start;
		padding: 2rem 1.25rem;
	}

	@media (min-width: 60rem) {
		nav a {
			min-height: 2.25rem;
		}

		.filters {
			position: sticky;
			top: var(--bar);
			z-index: 1;
			background: var(--desk);
		}
	}
</style>
