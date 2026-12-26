<script lang="ts">
	import CreateProject from '#lib/components/CreateProject.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>Projects – Errata</title></svelte:head>

{#if data.projects.length}
	<div class="unopened"><p>Select a project to view its devices</p></div>
{:else}
	<div class="page">
		<h1>Create your first project</h1>
		<p>Each project represents an app and holds its devices and notes.</p>
		<CreateProject />
	</div>
{/if}

<style>
	h1 {
		margin-bottom: 0.5rem;
	}

	h1 + p {
		margin-bottom: 1.25rem;
	}
</style>
