<script lang="ts">
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const keys = [
		['J', 'Open the next note'],
		['N', 'New note'],
		['/', 'Search'],
		['?', 'All keyboard shortcuts']
	];
</script>

<svelte:head><title>Notes – Errata</title></svelte:head>

{#if data.notes.length}
	<div class="unopened">
		<p>Select a note to read it</p>
		<dl class="small">
			{#each keys as [key, action] (key)}
				<div>
					<dt><kbd>{key}</kbd></dt>
					<dd>{action}</dd>
				</div>
			{/each}
		</dl>
	</div>
{/if}

<style>
	dl {
		display: grid;
		gap: 0.5rem;
	}

	dl > div {
		display: flex;
		align-items: baseline;
		gap: 0.75rem;
	}

	/* Phones and tablets have no use for them. */
	@media (hover: none) {
		dl {
			display: none;
		}
	}
</style>
