<script lang="ts">
	import { Plus } from '@lucide/svelte';
	import { goto, refreshAll } from '$app/navigation';
	import { api } from '#lib/api.ts';
	import Modal from '#lib/components/Modal.svelte';
	import NameForm from '#lib/components/NameForm.svelte';
	import type { Project } from '#lib/objects.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let creating = $state(false);

	async function create(name: string) {
		const { project } = await api<{ project: Project }>('POST', 'projects', { name });
		creating = false;
		await refreshAll();
		await goto(`/projects/${project.id}`);
	}
</script>

<svelte:head><title>Projects – Errata</title></svelte:head>

<main class="page">
	<div class="top">
		<h1>Projects</h1>
		{#if data.projects.length}
			<button class="button primary" onclick={() => (creating = true)}>
				<Plus size={18} /> New project
			</button>
		{/if}
	</div>

	{#if data.projects.length}
		<ul class="list">
			{#each data.projects as project (project.id)}
				<li>
					<a href="/projects/{project.id}">{project.name}</a>
					<a class="muted small" href="/notes?project={project.id}">
						{project.openNotes === 0 ? 'Nothing to do' : `${project.openNotes} to do`}
					</a>
				</li>
			{/each}
		</ul>
	{:else}
		<p>A project is one of your apps. Notes and devices belong to a project.</p>
		<NameForm label="Project name" placeholder="My app" action="Create project" onsubmit={create} />
	{/if}
</main>

<Modal bind:open={creating} title="New project">
	<NameForm label="Project name" placeholder="My app" action="Create project" onsubmit={create} />
</Modal>

<style>
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 1.25rem;
	}

	p {
		margin-bottom: 1.25rem;
	}

	li > a:first-child {
		padding: 0.35rem 0;
		font-weight: 600;
	}
</style>
