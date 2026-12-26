<script lang="ts">
	import { goto, refreshAll } from '$app/navigation';
	import { api, declare, messageOf, uploadAll } from '#lib/api.ts';
	import { kindLabel, kinds, type Kind, type Project } from '#lib/objects.ts';
	import { sendOnEnter } from '#lib/shortcuts.ts';
	import FileInput from './FileInput.svelte';
	import Modal from './Modal.svelte';

	interface Props {
		open: boolean;
		projects: Project[];
		/** The project to start with, if the list is filtered to one. */
		project?: string;
	}
	let { open = $bindable(), projects, project }: Props = $props();

	let projectId = $derived(project ?? projects[0]?.id);
	let kind = $state<Kind>('bug');
	let body = $state('');
	let files = $state<File[]>([]);
	let busy = $state(false);
	let problem = $state('');

	async function create(event: SubmitEvent) {
		event.preventDefault();
		busy = true;
		problem = '';
		try {
			const attachments = declare(files);
			const { id } = await api<{ id: number }>('POST', 'notes', {
				id: crypto.randomUUID(),
				projectId,
				kind,
				body,
				attachments
			});
			await uploadAll(files, attachments);
			open = false;
			body = '';
			files = [];
			await goto(`/notes/${id}`);
			await refreshAll();
		} catch (error) {
			problem = messageOf(error);
		} finally {
			busy = false;
		}
	}
</script>

<Modal bind:open title="New note">
	<form class="stack" onsubmit={create}>
		<label class="field wide">
			<span>Project</span>
			<select bind:value={projectId}>
				{#each projects as item (item.id)}<option value={item.id}>{item.name}</option>{/each}
			</select>
		</label>
		<fieldset>
			<legend class="visually-hidden">Kind</legend>
			{#each kinds as value (value)}
				<label><input type="radio" bind:group={kind} {value} /> {kindLabel[value]}</label>
			{/each}
		</fieldset>
		<label class="field wide">
			<span>Note</span>
			<textarea required bind:value={body} onkeydown={sendOnEnter}></textarea>
		</label>
		<FileInput bind:files />
		{#if problem}<p class="error" role="alert">{problem}</p>{/if}
		<button class="button primary" disabled={busy}>{busy ? 'Creating…' : 'Create note'}</button>
	</form>
</Modal>

<style>
	.wide {
		width: 100%;
	}

	fieldset {
		display: flex;
		gap: 1.25rem;
		padding: 0;
		margin: 0;
		border: 0;
	}

	fieldset label {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		min-height: 2.25rem;
	}

	textarea {
		--rows: 5;
	}
</style>
