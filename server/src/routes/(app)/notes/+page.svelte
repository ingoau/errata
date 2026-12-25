<script lang="ts">
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>Notes – Errata</title></svelte:head>

{#if data.notes.length}<p class="muted">Choose a note to read it.</p>{/if}

<style>
	p {
		padding: 0.9rem 2.5rem;
	}
</style>
