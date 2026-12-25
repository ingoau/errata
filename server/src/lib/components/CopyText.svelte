<script lang="ts">
	import { Check, Copy } from '@lucide/svelte';

	let { value, label, multiline = false }: { value: string; label: string; multiline?: boolean } =
		$props();

	let copied = $state(false);
	let element: HTMLElement;

	async function copy() {
		try {
			await navigator.clipboard.writeText(value);
			copied = true;
			setTimeout(() => (copied = false), 2000);
		} catch {
			// No clipboard access, for example on plain HTTP: select it so it can be copied by hand.
			getSelection()?.selectAllChildren(element);
		}
	}
</script>

<div class="copy">
	<code bind:this={element} class={{ multiline }} aria-label={label}>{value}</code>
	<button type="button" class="button" onclick={copy}>
		{#if copied}<Check size={16} /> Copied{:else}<Copy size={16} /> Copy{/if}
	</button>
</div>

<style>
	.copy {
		display: flex;
		align-items: start;
		gap: 0.5rem;
		width: 100%;
	}

	code {
		flex: 1;
		min-width: 0;
		padding: 0.6rem 0.75rem;
		overflow-x: auto;
		border-radius: 6px;
		background: var(--sheet);
		white-space: nowrap;
		user-select: all;
	}

	.multiline {
		white-space: pre;
	}
</style>
