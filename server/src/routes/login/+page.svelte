<script lang="ts">
	import { KeyRound, LogIn } from '@lucide/svelte';
	import { authClient, passkeyError } from '#lib/auth-client.ts';
	import Card from '#lib/components/Card.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let busy = $state(false);
	let problem = $derived(data.failed ? 'Signing in did not work. Try again.' : '');

	async function signIn() {
		busy = true;
		problem = '';
		const { error } =
			data.mode === 'passkey'
				? await authClient.signIn.passkey({})
				: await authClient.signIn.social({
						provider: 'oidc',
						callbackURL: data.after,
						errorCallbackURL: '/login'
					});
		if (error) {
			problem = passkeyError(error);
			busy = false;
		} else if (data.mode === 'passkey' && !data.oauth) {
			// During an MCP sign-in the server's answer already carries the next page.
			location.href = data.after;
		}
	}
</script>

<Card title={data.oauth ? 'Sign in to connect your agent' : 'Sign in'}>
	{#if data.unclaimed}
		<p>
			This server has no owner yet. Open the setup link that it printed in its logs when it started.
		</p>
	{:else}
		<button class="button primary" onclick={signIn} disabled={busy}>
			{#if data.mode === 'passkey'}
				<KeyRound size={18} /> Sign in with a passkey
			{:else}
				<LogIn size={18} /> Continue with {data.provider}
			{/if}
		</button>
		{#if problem}<p class="error" role="alert">{problem}</p>{/if}
		{#if data.mode === 'passkey'}
			<p class="muted small">New here? Ask the owner of this server for an invite link.</p>
		{/if}
	{/if}
</Card>
