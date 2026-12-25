<script lang="ts">
	import { kindLabel, type Kind } from '#lib/objects.ts';

	let { kind, size = 20 }: { kind: Kind; size?: number } = $props();

	// Proofreaders' marks: the looped "take this out" for a bug, the caret for something to put
	// in, and the pilcrow for everything else.
	const paths: Record<Kind, string> = {
		bug: 'M4.5 17.5C8 14.5 14 9.5 14.5 6c.3-2.3-2.6-2.7-3.7-.6-1.300 2.500.400 5.100 3.200 5.500 2.600.400 4.700-.400 6-1.900',
		idea: 'M4 18.500C7 14.500 9.500 9.500 12 4.500c2.200 5 4.700 10 8 14',
		other: 'M13 20V4.500M17.500 20V4.500M19 4.500h-8c-3 0-5 1.800-5 4.400s2 4.300 5 4.300h2'
	};
</script>

<svg
	class={kind}
	width={size}
	height={size}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width="2.25"
	stroke-linecap="round"
	stroke-linejoin="round"
	role="img"
	aria-label={kindLabel[kind]}
>
	<path d={paths[kind]} />
</svg>

<style>
	svg {
		flex: none;
		color: var(--graphite);
	}

	.bug {
		color: var(--red);
	}

	.idea {
		color: var(--blue);
	}
</style>
