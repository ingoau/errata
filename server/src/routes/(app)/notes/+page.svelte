<script lang="ts">
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>Notes – Errata</title></svelte:head>

{#if data.notes.length}
	<p class="muted">
		Select a note to read it, or press <kbd>J</kbd>. Press <kbd>?</kbd> for keyboard shortcuts.
	</p>
{/if}

<style>
	p {
		padding: 0.9rem 2.5rem;
	}
</style>
