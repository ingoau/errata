<script lang="ts">
	import CreateProject from '#lib/components/CreateProject.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>Projects – Errata</title></svelte:head>

<div class="page">
	{#if data.projects.length}
		<p class="muted">Choose a project to see its devices.</p>
	{:else}
		<h1>Create your first project</h1>
		<p>A project is one of your apps. Notes and devices belong to a project.</p>
		<CreateProject />
	{/if}
</div>

<style>
	h1 {
		margin-bottom: 0.5rem;
	}

	h1 + p {
		margin-bottom: 1.25rem;
	}
</style>
