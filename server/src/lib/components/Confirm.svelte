<script lang="ts">
	import { AlertDialog } from 'bits-ui';
	import { messageOf } from '#lib/api.ts';

	interface Props {
		open: boolean;
		title: string;
		description: string;
		/** What the button does, such as "Delete note". */
		action: string;
		onconfirm: () => Promise<unknown>;
		/** Runs after that, once this has closed, such as to leave the page of what was deleted. */
		ondone?: () => unknown;
	}
	let {
		open = $bindable(),
		title,
		description,
		action,
		onconfirm,
		ondone
	}: Props = $props();

	// Often the thing asked about is forgotten in order to close this, so it keeps showing what it
	// last asked while it shrinks away.
	let asked = { title: '', description: '', action: '' };
	const shown = $derived(open ? (asked = { title, description, action }) : asked);

	let busy = $state(false);
	let problem = $state('');
	let done = false;

	async function confirm(event: MouseEvent) {
		event.preventDefault();
		// The button can still be pressed while this shrinks away.
		if (busy || !open) return;
		busy = true;
		problem = '';
		try {
			await onconfirm();
			done = true;
			open = false;
		} catch (error) {
			problem = messageOf(error);
		} finally {
			busy = false;
		}
	}
</script>

<AlertDialog.Root
	bind:open
	onOpenChange={() => (problem = '')}
	onOpenChangeComplete={(isOpen) => {
		if (isOpen || !done) return;
		done = false;
		ondone?.();
	}}
>
	<AlertDialog.Portal>
		<AlertDialog.Overlay class="modal-overlay fade" />
		<AlertDialog.Content class="modal grow">
			<header><AlertDialog.Title level={2}>{shown.title}</AlertDialog.Title></header>
			<AlertDialog.Description class="modal-description muted">
				{shown.description}
			</AlertDialog.Description>
			{#if problem}<p class="error" role="alert">{problem}</p>{/if}
			<div class="actions">
				<AlertDialog.Cancel class="button">Cancel</AlertDialog.Cancel>
				<AlertDialog.Action class="button primary" disabled={busy} onclick={confirm}>
					{shown.action}
				</AlertDialog.Action>
			</div>
		</AlertDialog.Content>
	</AlertDialog.Portal>
</AlertDialog.Root>
