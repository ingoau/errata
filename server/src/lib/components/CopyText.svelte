<script lang="ts">
	import { Copy } from '@lucide/svelte';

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
		<!-- Both take up their space, so that the button stays the same size. -->
		<span class={{ hidden: copied }}><Copy size={16} /> Copy</span>
		<span class={{ hidden: !copied }}>
			<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
				<path class={{ tick: copied }} d="m4 12 5 5L20 6" pathLength="1" />
			</svg>
			Copied
		</span>
	</button>
</div>

<style>
	.copy {
		display: flex;
		align-items: start;
		gap: 0.5rem;
		width: 100%;
	}

	button {
		display: inline-grid;
	}

	button > span {
		display: flex;
		grid-area: 1 / 1;
		align-items: center;
		justify-content: center;
		gap: 0.45rem;
	}

	.hidden {
		visibility: hidden;
	}

	svg {
		fill: none;
		stroke: currentColor;
		stroke-linecap: round;
		stroke-linejoin: round;
		stroke-width: 2;
	}

	code {
		flex: 1;
		min-width: 0;
		min-height: 2.75rem;
		padding: 0.6rem 0.75rem;
		overflow-x: auto;
		border-radius: 8px;
		background: var(--sheet);
		white-space: nowrap;
		user-select: all;
	}

	.multiline {
		white-space: pre;
	}

	code:not(.multiline) {
		align-content: center;
	}

	@media (min-width: 700px) {
		code {
			min-height: 2.5rem;
		}
	}
</style>
