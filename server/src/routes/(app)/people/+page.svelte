<script lang="ts">
	import { Ellipsis, Plus } from '@lucide/svelte';
	import { DropdownMenu } from 'bits-ui';
	import { refreshAll } from '$app/navigation';
	import { api, messageOf } from '#lib/api.ts';
	import Confirm from '#lib/components/Confirm.svelte';
	import CopyText from '#lib/components/CopyText.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import Time from '#lib/components/Time.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	type Person = (typeof data.people)[number];

	const roles = { owner: 'Owner', admin: 'Admin', member: '' };

	let inviteOpen = $state(false);
	let inviteUrl = $state('');
	let problem = $state('');
	let removing = $state<Person | null>(null);
	let promoting = $state<Person | null>(null);

	async function invite() {
		problem = '';
		try {
			inviteUrl = (await api<{ url: string }>('POST', 'invites')).url;
			inviteOpen = true;
			await refreshAll();
		} catch (error) {
			problem = messageOf(error);
		}
	}
</script>

<svelte:head><title>People – Errata</title></svelte:head>

<main class="page">
	<div class="top">
		<h1>People</h1>
		{#if data.canManage}
			<button class="button primary" onclick={invite}><Plus size={18} /> Invite someone</button>
		{/if}
	</div>
	{#if data.mode === 'oidc'}
		<p class="muted">Your identity provider decides who can sign in and who is an admin.</p>
	{:else if !data.canManage}
		<p class="muted">The owner invites and removes people.</p>
	{/if}
	{#if problem}<p class="error" role="alert">{problem}</p>{/if}

	<ul class="list">
		{#each data.people as person (person.id)}
			<li>
				<div>
					<strong>{person.name}</strong>
					<span class="muted small">
						{[person.me && 'You', roles[person.role], person.suspended && 'Signed out by your identity provider']
							.filter(Boolean)
							.join(', ')}
					</span>
				</div>
				{#if data.canManage && !person.me}
					<DropdownMenu.Root>
						<DropdownMenu.Trigger class="button quiet icon" aria-label="Actions for {person.name}">
							<Ellipsis size={20} />
						</DropdownMenu.Trigger>
						<DropdownMenu.Portal>
							<DropdownMenu.Content class="menu fade" sideOffset={4} align="end">
								<DropdownMenu.Item class="menu-item" onSelect={() => (promoting = person)}>
									Make owner
								</DropdownMenu.Item>
								<DropdownMenu.Item class="menu-item danger" onSelect={() => (removing = person)}>
									Remove
								</DropdownMenu.Item>
							</DropdownMenu.Content>
						</DropdownMenu.Portal>
					</DropdownMenu.Root>
				{/if}
			</li>
		{/each}
	</ul>

	{#if data.invites.length}
		<section class="section">
			<h2>Unused invite links</h2>
			<ul class="list">
				{#each data.invites as item (item.id)}
					<li>
						<span>Created <Time value={item.createdAt} />, works for a week</span>
						<button
							class="button"
							onclick={() => api('DELETE', `invites/${item.id}`).then(() => refreshAll())}
						>
							Cancel link
						</button>
					</li>
				{/each}
			</ul>
		</section>
	{/if}
</main>

<Modal
	bind:open={inviteOpen}
	sticky
	title="Invite link"
	description="Send this to one person. It works once, for a week, and lets them choose a name and create a passkey."
>
	<CopyText value={inviteUrl} label="Invite link" />
	<p class="muted small note">This is the only time the link is shown.</p>
</Modal>

<Confirm
	bind:open={() => removing !== null, (open) => !open && (removing = null)}
	title="Remove {removing?.name}?"
	description="They are signed out everywhere, and their devices, API tokens and connected agents stop working now. Their notes and comments stay."
	action="Remove {removing?.name}"
	onconfirm={async () => {
		await api('DELETE', `people/${removing!.id}`);
		await refreshAll();
	}}
/>
<Confirm
	bind:open={() => promoting !== null, (open) => !open && (promoting = null)}
	title="Make {promoting?.name} the owner?"
	description="You become an ordinary member. Only {promoting?.name} can give ownership back."
	action="Make owner"
	danger={false}
	onconfirm={async () => {
		await api('POST', `people/${promoting!.id}/owner`);
		await refreshAll();
	}}
/>

<style>
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 0.75rem;
	}

	.list {
		margin-top: 1rem;
	}

	.list > li {
		min-height: 3.75rem;
	}

	.note {
		margin-top: 0.75rem;
	}
</style>
