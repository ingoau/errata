<script lang="ts">
	import { authClient } from '#lib/auth-client.ts';
	import Card from '#lib/components/Card.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let busy = $state(false);
	let problem = $state('');

	async function answer(accept: boolean) {
		busy = true;
		problem = '';
		// The client library sends the browser on to the MCP client when this succeeds.
		const { error } = await authClient.oauth2.consent({ accept });
		if (error) {
			problem = error.message ?? 'Could not complete authorization. Start again from your MCP client.';
			busy = false;
		}
	}
</script>

<Card title="Connect {data.client}?">
	<p>{data.client} wants to access Errata as {data.me}. It will be able to:</p>
	<ul>
		<li>read notes and your visible attachments across all projects</li>
		<li>edit and share your attachments</li>
		<li>change note status</li>
		<li>add comments as “{data.byline}”</li>
	</ul>
	<dl class="small">
		{#if data.publisher}
			<dt>Identified by</dt>
			<dd>{data.publisher}</dd>
		{/if}
		<dt>Returns to</dt>
		<dd>{data.destination}</dd>
	</dl>
	{#if problem}<p class="error" role="alert">{problem}</p>{/if}
	<div class="row">
		<button class="button primary" disabled={busy} onclick={() => answer(true)}>Approve</button>
		<button class="button" disabled={busy} onclick={() => answer(false)}>Cancel</button>
	</div>
	<p class="muted small">Only approve if you started this connection. You can disconnect it anytime in Settings.</p>
</Card>

<style>
	ul {
		display: grid;
		gap: 0.3rem;
		padding-left: 1.2rem;
		list-style: disc;
	}

	dl {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: 0.25rem 1rem;
	}

	dt {
		color: var(--graphite);
	}

	dd {
		overflow-wrap: anywhere;
	}
</style>
