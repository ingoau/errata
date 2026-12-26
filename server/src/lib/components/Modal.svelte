<script lang="ts">
	import { X } from '@lucide/svelte';
	import { Dialog } from 'bits-ui';
	import type { Snippet } from 'svelte';

	interface Props {
		open: boolean;
		title: string;
		description?: string;
		children: Snippet;
		/** Set when closing by accident would lose something that is only shown once. */
		sticky?: boolean;
		onclose?: () => void;
	}
	let {
		open = $bindable(),
		title,
		description,
		children,
		sticky = false,
		onclose
	}: Props = $props();
</script>

<Dialog.Root bind:open onOpenChangeComplete={(isOpen) => !isOpen && onclose?.()}>
	<Dialog.Portal>
		<Dialog.Overlay class="modal-overlay fade" />
		<Dialog.Content class="modal fade" interactOutsideBehavior={sticky ? 'ignore' : 'close'}>
			<header>
				<Dialog.Title level={2}>{title}</Dialog.Title>
				<Dialog.Close class="button quiet icon" aria-label="Close"><X size={20} /></Dialog.Close>
			</header>
			{#if description}
				<Dialog.Description class="modal-description muted">{description}</Dialog.Description>
			{/if}
			{@render children()}
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>

<style>
	:global {
		.modal-overlay {
			position: fixed;
			inset: 0;
			z-index: 20;
			background: rgb(0 0 0 / 0.55);
		}

		.modal {
			position: fixed;
			z-index: 21;
			inset: auto 0 0;
			max-height: calc(100dvh - 2rem);
			padding: 1rem 1.25rem calc(1.25rem + env(safe-area-inset-bottom));
			overflow-y: auto;
			border-radius: 14px 14px 0 0;
			background: var(--paper);
			outline: none;
		}

		.modal > header {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: 1rem;
			margin: 0 -0.6rem 0.75rem 0;
			font-size: 1.125rem;
			font-weight: 600;
			letter-spacing: -0.01em;
		}

		.modal-description {
			margin: -0.25rem 0 1rem;
		}

		@media (min-width: 700px) {
			.modal {
				inset: 12vh auto auto 50%;
				width: 29rem;
				max-width: calc(100vw - 2rem);
				max-height: 80vh;
				padding: 1.25rem 1.5rem 1.5rem;
				border-radius: 14px;
				translate: -50% 0;
			}
		}
	}
</style>
