<script lang="ts">
	import { Plus } from '@lucide/svelte';
	import { refreshAll } from '$app/navigation';
	import { api, messageOf } from '#lib/api.ts';
	import { authClient, passkeyError } from '#lib/auth-client.ts';
	import Confirm from '#lib/components/Confirm.svelte';
	import CopyText from '#lib/components/CopyText.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import Time from '#lib/components/Time.svelte';
	import { feedback, setFeedback, writeFeedback } from '#lib/feedback.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	/** Something about to be deleted, and how to do it. */
	let removing = $state<{
		title: string;
		description: string;
		action: string;
		run: () => Promise<unknown>;
	} | null>(null);

	let passkeyProblem = $state('');
	async function addPasskey() {
		passkeyProblem = '';
		const { error } = await authClient.passkey.addPasskey({});
		if (error) passkeyProblem = passkeyError(error);
		await refreshAll();
	}

	let creating = $state(false);
	let token = $state('');
	let name = $state('');
	let access = $state<'read' | 'write'>('read');
	let scope = $state<'all' | 'some'>('all');
	let chosen = $state<string[]>([]);
	let problem = $state('');

	async function createToken(event: SubmitEvent) {
		event.preventDefault();
		problem = '';
		try {
			const result = await api<{ token: string }>('POST', 'tokens', {
				name,
				canWrite: access === 'write',
				projects: scope === 'all' ? null : chosen
			});
			token = result.token;
			name = '';
			await refreshAll();
		} catch (error) {
			problem = messageOf(error);
		}
	}
</script>

<svelte:head><title>Settings – Errata</title></svelte:head>

<div class="page">
	<h1>Settings</h1>

	<section class="section">
		<h2>Agents</h2>
		<p>
			Add this URL to an MCP client such as Claude Code, then authenticate. Connected agents can
			read notes, change their status and add comments.
		</p>
		<CopyText value={data.mcpUrl} label="MCP URL" />
		{#if data.apps.length}
			<ul class="list">
				{#each data.apps as app (app.id)}
					<li>
						<div>
							<strong>{app.name}</strong>
							<p class="muted small">
								Connected <Time value={app.connectedAt} />, writes as “{app.byline}”
							</p>
						</div>
						<button
							class="button danger"
							aria-label="Disconnect {app.name}"
							onclick={() =>
								(removing = {
									title: `Disconnect ${app.name}?`,
									description: 'It will lose access immediately. You can reconnect it anytime.',
									action: 'Disconnect',
									run: () => api('DELETE', `apps/${app.id}`)
								})}
						>
							Disconnect
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	{#if data.passkeys}
		<section class="section">
			<div class="top">
				<h2>Passkeys</h2>
				<button class="button" onclick={addPasskey}><Plus size={18} /> Add passkey</button>
			</div>
			{#if passkeyProblem}<p class="error" role="alert">{passkeyProblem}</p>{/if}
			<ul class="list">
				{#each data.passkeys as passkey (passkey.id)}
					<li>
						<div>
							<strong>{passkey.name}</strong>
							<p class="muted small">Added <Time value={passkey.createdAt} /></p>
						</div>
						{#if data.passkeys.length > 1}
							<button
								class="button danger"
								aria-label="Delete {passkey.name}"
								onclick={() =>
									(removing = {
										title: `Delete ${passkey.name}?`,
										description: 'You won’t be able to sign in with this passkey.',
										action: 'Delete passkey',
										run: async () => {
											const { error } = await authClient.passkey.deletePasskey({ id: passkey.id });
											if (error) throw new Error(error.message);
										}
									})}
							>
								Delete
							</button>
						{/if}
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	<section class="section">
		<div class="top">
			<h2>API tokens</h2>
			<button class="button" onclick={() => (creating = true)}><Plus size={18} /> New token</button>
		</div>
		{#if data.tokens.length}
			<ul class="list">
				{#each data.tokens as item (item.id)}
					<li>
						<div>
							<strong>{item.name}</strong>
							<p class="muted small">
								{item.canWrite ? 'Read and write' : 'Read only'},
								{item.projects ? item.projects.join(', ') : 'all projects'},
								{#if item.lastUsedAt}last used <Time value={item.lastUsedAt} />{:else}never used{/if}
							</p>
						</div>
						<button
							class="button danger"
							aria-label="Delete {item.name}"
							onclick={() =>
								(removing = {
									title: `Delete ${item.name}?`,
									description: 'Anything using this token will lose access immediately.',
									action: 'Delete token',
									run: () => api('DELETE', `tokens/${item.id}`)
								})}
						>
							Delete
						</button>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="muted">Create a token for scripts that use the REST API.</p>
		{/if}
	</section>

	<section class="section">
		<h2>Developer settings</h2>
		<label class="row">
			<input
				type="checkbox"
				checked={feedback.enabled}
				onchange={async ({ currentTarget }) => {
					await setFeedback(currentTarget.checked);
					currentTarget.checked = feedback.enabled;
				}}
			/>
			Enable Errata in this browser
		</label>
		<p class="muted">
			Send bugs and ideas about the dashboard to a project of your choice. Use its
			<strong>Add device</strong> code the first time you write a note.
		</p>
		<p class="muted small">
			This browser keeps the connection, draft and pending notes after you sign out. Anyone
			using the same browser profile can see them and send notes using your connection.
		</p>
		{#if feedback.problem}<p class="error" role="alert">{feedback.problem}</p>{/if}
		{#if feedback.enabled}
			<div class="row">
				<button class="button" onclick={writeFeedback}>Note about Errata</button>
				<span class="muted small">Alt+Shift+F (Option+Shift+F on Mac)</span>
			</div>
		{/if}
	</section>
</div>

<Modal
	bind:open={creating}
	sticky={token !== ''}
	title={token ? 'API token created' : 'New API token'}
	onclose={() => (token = '')}
>
	{#if token}
		<div class="stack">
			<CopyText value={token} label="API token" />
			<p class="muted small">
				Copy it now. It won’t be shown again. Send it as <code>Authorization: Bearer …</code>.
			</p>
			<button class="button primary" onclick={() => (creating = false)}>Done</button>
		</div>
	{:else}
		<form class="stack" onsubmit={createToken}>
			<label class="field wide">
				<span>Name</span>
				<!-- svelte-ignore a11y_autofocus (this opens in response to a click) -->
				<input
					required
					maxlength="100"
					autocomplete="off"
					autofocus
					placeholder="Release script"
					bind:value={name}
				/>
			</label>
			<fieldset>
				<legend>Access</legend>
				<label><input type="radio" bind:group={access} value="read" /> Read only</label>
				<label><input type="radio" bind:group={access} value="write" /> Read and write</label>
			</fieldset>
			<fieldset>
				<legend>Projects</legend>
				<label><input type="radio" bind:group={scope} value="all" /> All projects, including future ones</label>
				<label><input type="radio" bind:group={scope} value="some" /> Selected projects</label>
				{#if scope === 'some'}
					<div class="projects">
						{#each data.projects as project (project.id)}
							<label>
								<input type="checkbox" bind:group={chosen} value={project.id} /> {project.name}
							</label>
						{/each}
					</div>
				{/if}
			</fieldset>
			{#if problem}<p class="error" role="alert">{problem}</p>{/if}
			<button class="button primary">Create token</button>
		</form>
	{/if}
</Modal>

<Confirm
	bind:open={() => removing !== null, (open) => !open && (removing = null)}
	title={removing?.title ?? ''}
	description={removing?.description ?? ''}
	action={removing?.action ?? ''}
	onconfirm={async () => {
		await removing!.run();
		await refreshAll();
	}}
/>

<style>
	.section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.9rem;
	}

	.top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
	}

	.wide {
		width: 100%;
	}

	fieldset {
		display: grid;
		gap: 0.25rem;
		width: 100%;
		padding: 0;
		margin: 0;
		border: 0;
	}

	fieldset label {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		min-height: 2.25rem;
	}

	.projects {
		max-height: 12rem;
		padding-left: 1.7rem;
		overflow-y: auto;
	}
</style>
