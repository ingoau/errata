<script lang="ts">
	import type { Status } from '#lib/objects.ts';

	/** `written` draws the tick stroke by stroke. */
	let { status, written = false }: { status: Status; written?: boolean } = $props();
</script>

<svg class={status} width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
	<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="2" />
	{#if status === 'in_progress'}
		<path d="M8 4.500a3.500 3.500 0 0 1 0 7z" fill="currentColor" />
	{:else if status === 'done'}
		<circle cx="8" cy="8" r="7" fill="currentColor" />
		<path
			class={{ tick: written }}
			d="m4.900 8.300 2.200 2.200 4-4.600"
			pathLength="1"
			fill="none"
			stroke="var(--paper)"
			stroke-width="1.800"
		/>
	{/if}
</svg>

<style>
	svg {
		flex: none;
		color: var(--graphite);
	}

	.in_progress {
		color: var(--amber);
	}

	.done {
		color: var(--green);
	}
</style>
