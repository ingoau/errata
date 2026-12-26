<script lang="ts">
	import type { Snippet } from 'svelte';

	let { title, children }: { title: string; children: Snippet } = $props();
</script>

<svelte:head><title>{title} – Errata</title></svelte:head>

<!-- The small centred page used wherever nobody is signed in yet. -->
<main>
	<p class="brand"><img class="logo" src="/icon.svg" alt="" width="32" height="32" /> errata</p>
	<h1>{title}</h1>
	{@render children()}
</main>

<style>
	main {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1.1rem;
		width: min(26rem, 100%);
		padding: clamp(2rem, 14vh, 8rem) 1.25rem 3rem;
		margin: 0 auto;
	}

	.brand {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		margin-bottom: 0.75rem;
		font-size: 1.25rem;
		font-weight: 600;
		letter-spacing: -0.03em;
	}
</style>
