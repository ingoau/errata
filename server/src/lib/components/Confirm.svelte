<script lang="ts">
	import { AlertDialog } from 'bits-ui';
	import { messageOf } from '#lib/api.ts';

	interface Props {
		open: boolean;
		title: string;
		description: string;
		/** What the button does, such as "Delete note". */
		action: string;
		danger?: boolean;
		onconfirm: () => Promise<unknown>;
	}
	let {
		open = $bindable(),
		title,
		description,
		action,
		danger = true,
		onconfirm
	}: Props = $props();

	let busy = $state(false);
	let problem = $state('');

	async function confirm(event: MouseEvent) {
		event.preventDefault();
		busy = true;
		problem = '';
		try {
			await onconfirm();
			open = false;
		} catch (error) {
			problem = messageOf(error);
		} finally {
			busy = false;
		}
	}
</script>

<AlertDialog.Root bind:open onOpenChange={() => (problem = '')}>
	<AlertDialog.Portal>
		<AlertDialog.Overlay class="modal-overlay fade" />
		<AlertDialog.Content class="modal fade">
			<header><AlertDialog.Title level={2}>{title}</AlertDialog.Title></header>
			<AlertDialog.Description class="modal-description muted">
				{description}
			</AlertDialog.Description>
			{#if problem}<p class="error" role="alert">{problem}</p>{/if}
			<div class="actions">
				<AlertDialog.Cancel class="button">Cancel</AlertDialog.Cancel>
				<AlertDialog.Action
					class={['button primary', danger && 'danger']}
					disabled={busy}
					onclick={confirm}
				>
					{action}
				</AlertDialog.Action>
			</div>
		</AlertDialog.Content>
	</AlertDialog.Portal>
</AlertDialog.Root>
