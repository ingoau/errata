<script lang="ts">
	import { messageOf } from '#lib/api.ts';

	interface Props {
		label: string;
		action: string;
		placeholder?: string;
		hint?: string;
		onsubmit: (name: string) => Promise<unknown>;
	}
	let { label, action, placeholder, hint, onsubmit }: Props = $props();

	let value = $state('');
	let busy = $state(false);
	let problem = $state('');

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		busy = true;
		problem = '';
		try {
			await onsubmit(value);
			value = '';
		} catch (error) {
			problem = messageOf(error);
		} finally {
			busy = false;
		}
	}
</script>

<form class="stack" onsubmit={submit}>
	<label class="field">
		<span>{label}</span>
		{#if hint}<span class="hint muted small">{hint}</span>{/if}
		<!-- svelte-ignore a11y_autofocus (these forms open in response to a click) -->
		<input required maxlength="100" autocomplete="off" autofocus {placeholder} bind:value />
	</label>
	{#if problem}<p class="error" role="alert">{problem}</p>{/if}
	<button class="button primary" disabled={busy}>{action}</button>
</form>

<style>
	.field {
		width: 100%;
	}

	.hint {
		font-weight: 400;
	}
</style>
