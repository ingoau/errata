<script lang="ts">
	import { Plus } from '@lucide/svelte';
	import { page } from '$app/state';
	import CreateProject from '#lib/components/CreateProject.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import Panes from '#lib/components/Panes.svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	let creating = $state(false);
</script>

{#snippet side()}
	{#if data.projects.length}
		<ul class="rows">
			{#each data.projects as project (project.id)}
				<li>
					<a
						href="/projects/{project.id}"
						aria-current={page.params.id === project.id ? 'page' : undefined}
					>
						<strong>{project.name}</strong>
						<span class="muted small">
							{project.openNotes === 0 ? 'Nothing to do' : `${project.openNotes} to do`}
						</span>
					</a>
				</li>
			{/each}
		</ul>
		<button class="button" onclick={() => (creating = true)}><Plus size={18} /> New project</button>
	{/if}
{/snippet}

<Panes {side} narrow={page.params.id ? 'main' : data.projects.length ? 'side' : 'both'}>
	{@render children()}
</Panes>

<Modal bind:open={creating} title="New project">
	<CreateProject oncreated={() => (creating = false)} />
</Modal>

<style>
	li a {
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: baseline;
		gap: 1rem;
	}

	strong {
		font-weight: 600;
		overflow-wrap: anywhere;
	}

	.button {
		margin: 0.75rem 1.25rem;
	}
</style>
