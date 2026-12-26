<script lang="ts">
	import { ArrowLeft, Plus } from '@lucide/svelte';
	import { goto, refreshAll } from '$app/navigation';
	import { api } from '#lib/api.ts';
	import Confirm from '#lib/components/Confirm.svelte';
	import CopyText from '#lib/components/CopyText.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import NameForm from '#lib/components/NameForm.svelte';
	import Time from '#lib/components/Time.svelte';
	import type { Device } from '#lib/objects.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let adding = $state(false);
	let added = $state<{ device: Device; code: string; qr: string } | null>(null);
	let revoking = $state<Device | null>(null);
	let deleting = $state(false);

	async function add(name: string) {
		added = await api('POST', `projects/${data.project.id}/devices`, { name });
		await refreshAll();
	}
</script>

<svelte:head><title>{data.project.name} – Errata</title></svelte:head>

<div class="page">
	<a class="button quiet icon back" href="/projects" aria-label="Back to projects">
		<ArrowLeft size={20} />
	</a>
	<h1>{data.project.name}</h1>
	<p class="muted">
		Created by {data.project.createdBy}, <Time value={data.project.createdAt} />.
		<a href="/notes?project={data.project.id}">View notes</a>
	</p>

	<section class="section">
		<div class="top">
			<h2>Devices</h2>
			<button class="button primary" onclick={() => (adding = true)}>
				<Plus size={18} /> Add device
			</button>
		</div>
		{#if data.devices.length}
			<ul class="list">
				{#each data.devices as device (device.id)}
					<li>
						<div>
							<strong>{device.name}</strong>
							<p class="muted small">
								Added by {device.createdBy},
								{#if device.lastSeenAt}last used <Time value={device.lastSeenAt} />{:else}never used{/if}
							</p>
						</div>
						{#if device.mine}
							<button
								class="button danger"
								aria-label="Revoke {device.name}"
								onclick={() => (revoking = device)}
							>
								Revoke
							</button>
						{/if}
					</li>
				{/each}
			</ul>
		{:else}
			<p>
				Add each phone or browser you test on. You’ll get a connection code to scan or paste in the
				app.
			</p>
		{/if}
	</section>

	{#if data.admin}
		<section class="section stack">
			<h2>Delete project</h2>
			<p>Permanently deletes all notes in this project and disconnects its devices.</p>
			<button class="button danger" onclick={() => (deleting = true)}>Delete project</button>
		</section>
	{/if}
</div>

<Modal
	bind:open={adding}
	sticky={added !== null}
	title={added ? `Connect ${added.device.name}` : 'Add device'}
	onclose={() => (added = null)}
>
	{#if added}
		<div class="connect">
			<p>On a phone, scan this QR code from Errata inside the app.</p>
			<!-- eslint-disable-next-line svelte/no-at-html-tags (an SVG our own server drew) -->
			<div class="qr" role="img" aria-label="Connection QR code">{@html added.qr}</div>
			<p>In a browser, or if you can’t scan, paste this connection code.</p>
			<CopyText value={added.code} label="Connection code" />
			<p class="muted small">
				Copy or scan it now. It won’t be shown again. Anyone with this code can send notes to
				{data.project.name}, but can’t read existing notes.
			</p>
			<button class="button primary" onclick={() => (adding = false)}>Done</button>
		</div>
	{:else}
		<NameForm
			label="Device name"
			hint="Helps you see which device sent a note"
			placeholder="Pixel 8"
			action="Add device"
			onsubmit={add}
		/>
	{/if}
</Modal>

<Confirm
	bind:open={() => revoking !== null, (open) => !open && (revoking = null)}
	title="Revoke {revoking?.name}?"
	description="This device won’t be able to send new notes. Existing notes stay. To reconnect it, add a new device."
	action="Revoke device"
	onconfirm={async () => {
		await api('DELETE', `devices/${revoking!.id}`);
		await refreshAll();
	}}
/>
<Confirm
	bind:open={deleting}
	title="Delete {data.project.name}?"
	description="All notes, comments and attachments in this project will be permanently deleted for everyone."
	action="Delete project"
	onconfirm={async () => {
		await api('DELETE', `projects/${data.project.id}`);
		await goto('/projects');
		await refreshAll();
	}}
/>

<style>
	.top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 1rem;
	}

	h1 {
		overflow-wrap: anywhere;
	}

	.connect {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.9rem;
	}

	.qr {
		width: min(15rem, 100%);
		margin: 0 auto;
		overflow: hidden;
		border-radius: 8px;
		background: #fff;
	}
</style>
