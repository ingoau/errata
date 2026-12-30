<script lang="ts">
	import { goto, refreshAll } from '$app/navigation';
	import { api, declare, type PendingFile, messageOf, uploadAll } from '#lib/api.ts';
	import { kindLabel, kinds, type Kind, type Project } from '#lib/objects.ts';
	import { sendOnEnter } from '#lib/shortcuts.ts';
	import FileInput from './FileInput.svelte';
	import KindMark from './KindMark.svelte';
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
	let files = $state<PendingFile[]>([]);
	let busy = $state(false);
	let problem = $state('');

	/** What was written has become a note, so it can go once nobody sees the form any more. */
	let created = false;

	function clear() {
		if (!created) return;
		created = false;
		body = '';
		files = [];
	}

	async function create(event: SubmitEvent) {
		event.preventDefault();
		if (busy || !open) return;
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
			created = true;
			open = false;
			await goto(`/notes/${id}`);
			await refreshAll();
		} catch (error) {
			problem = messageOf(error);
		} finally {
			busy = false;
		}
	}
</script>

<Modal bind:open title="New note" onclose={clear}>
	<form class="stack" onsubmit={create}>
		<label class="field wide">
			<span>Project</span>
			<select bind:value={projectId}>
				{#each projects as item (item.id)}<option value={item.id}>{item.name}</option>{/each}
			</select>
		</label>
		<div class="segments wide" role="radiogroup" aria-label="Kind">
			{#each kinds as value (value)}
				<label>
					<input class="visually-hidden" type="radio" name="kind" bind:group={kind} {value} />
					<span aria-hidden="true"><KindMark kind={value} size={18} /></span>
					{kindLabel[value]}
				</label>
			{/each}
		</div>
		<label class="field wide">
			<span>Note</span>
			<!-- svelte-ignore a11y_autofocus (this opens in order to write something) -->
			<textarea required autofocus bind:value={body} onkeydown={sendOnEnter}></textarea>
		</label>
		{#if problem}<p class="error" role="alert">{problem}</p>{/if}
		<div class="row wide">
			<FileInput bind:files />
			<button class="button primary" disabled={busy}>{busy ? 'Creating…' : 'Create note'}</button>
		</div>
	</form>
</Modal>

<style>
	.wide {
		width: 100%;
	}

	.segments > label {
		flex: 1;
	}

	.primary {
		margin-left: auto;
	}

	textarea {
		--rows: 5;
	}
</style>
