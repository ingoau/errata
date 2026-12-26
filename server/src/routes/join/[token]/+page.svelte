<script lang="ts">
	import { KeyRound } from '@lucide/svelte';
	import { page } from '$app/state';
	import { authClient, passkeyError } from '#lib/auth-client.ts';
	import Card from '#lib/components/Card.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const titles = {
		setup: 'Claim this server',
		invite: 'Join this server',
		recover: 'Add a new passkey'
	};

	let name = $state('');
	let busy = $state(false);
	let problem = $state('');

	async function join(event: SubmitEvent) {
		event.preventDefault();
		busy = true;
		problem = '';
		// With somebody signed in, the passkey would be added to their account instead.
		if (data.signedInAs) await authClient.signOut();
		const { error } = await authClient.passkey.addPasskey({
			context: JSON.stringify({ token: page.params.token, name }),
			createSession: true
		});
		if (error) {
			problem = passkeyError(error);
			busy = false;
		} else {
			location.href = '/';
		}
	}
</script>

{#if data.kind}
	<Card title={titles[data.kind]}>
		<form class="stack" onsubmit={join}>
			{#if data.kind === 'setup'}
				<p>You’ll be the owner, with permission to invite and remove people.</p>
			{:else if data.kind === 'recover'}
				<p>This passkey will let you sign in as {data.name}.</p>
			{/if}
			{#if data.kind !== 'recover'}
				<label class="field">
					<span>Your name</span>
					<input required maxlength="60" autocomplete="username" bind:value={name} />
				</label>
			{/if}
			<button class="button primary" disabled={busy}><KeyRound size={18} /> Create passkey</button>
			{#if problem}<p class="error" role="alert">{problem}</p>{/if}
			<p class="muted small">
				{#if data.signedInAs}
					You’re signed in as {data.signedInAs}. Continuing will sign you out first.
				{:else}
					Your device will ask for your fingerprint, face or PIN instead of a password.
				{/if}
			</p>
		</form>
	</Card>
{:else}
	<Card title="Invalid link">
		<p>This link may be expired, used, cancelled or incomplete. Ask for a new one.</p>
		<a class="button" href="/login">Sign in</a>
	</Card>
{/if}

<style>
	.field {
		width: 100%;
	}
</style>
