<script lang="ts">
	import { browser } from '$app/env';
	import Card from '#lib/components/Card.svelte';
	import CopyText from '#lib/components/CopyText.svelte';

	// The token is in the fragment, so it is only known in the browser.
	const code = browser && location.hash.startsWith('#ed_') ? location.href : '';
</script>

<svelte:head><meta name="robots" content="noindex" /></svelte:head>

<Card title="Connect an app to Errata">
	{#if code}
		<p>This code belongs in your app, not in a browser. Copy it, then open Errata inside the app and paste it there.</p>
		<CopyText value={code} label="Connection code" />
	{:else}
		<p>
			To connect an app, open its project in Errata, add a device, and scan or paste the code you get.
		</p>
	{/if}
</Card>
