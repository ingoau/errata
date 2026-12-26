<script lang="ts">
	import { X } from '@lucide/svelte';
	import { Dialog } from 'bits-ui';
	import { untrack, type Snippet } from 'svelte';

	interface Props {
		open: boolean;
		title: string;
		description?: string;
		children: Snippet;
		/** Set when closing by accident would lose something that is only shown once. */
		sticky?: boolean;
		/** Called once this is out of sight, or opened again before it was. */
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

	let content = $state<HTMLElement | null>(null);

	let used = false;
	function closed() {
		used = false;
		onclose?.();
	}
	$effect.pre(() => {
		if (!open) return;
		if (used) untrack(closed);
		used = true;
	});

	/** Starts at the field to fill in, if there is one, instead of at the button that closes this. */
	function focusField(event: Event) {
		const field = content?.querySelector<HTMLElement>('[autofocus]');
		if (!field) return;
		event.preventDefault();
		field.focus();
	}
</script>

<Dialog.Root bind:open onOpenChangeComplete={(isOpen) => !isOpen && closed()}>
	<Dialog.Portal>
		<Dialog.Overlay class="modal-overlay fade" />
		<Dialog.Content
			bind:ref={content}
			class="modal grow"
			interactOutsideBehavior={sticky ? 'ignore' : 'close'}
			onOpenAutoFocus={focusField}
		>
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
			background: light-dark(rgb(20 20 22 / 0.4), rgb(0 0 0 / 0.6));
		}

		.modal {
			--grow-shift: 0 2.5rem;

			position: fixed;
			z-index: 21;
			inset: auto 0 0;
			max-height: calc(100dvh - 2rem);
			padding: 1rem 1.25rem calc(1.25rem + env(safe-area-inset-bottom));
			overflow-y: auto;
			border: solid var(--rim);
			border-width: 1px 0 0;
			border-radius: 14px 14px 0 0;
			background: var(--paper);
			box-shadow: 0 16px 56px rgb(0 0 0 / 0.24);
			outline: none;
			transform-origin: bottom;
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

		.modal .actions {
			margin-top: 1.25rem;
		}

		.modal .stack > .primary {
			justify-self: end;
		}

		@media (max-width: 699.99px) {
			.modal .actions > .button {
				flex: 1;
			}

			.modal .stack > .primary {
				justify-self: stretch;
			}
		}

		@media (min-width: 700px) {
			.modal {
				--grow-shift: 0 0.5rem;

				inset: 12vh 0 auto;
				width: 29rem;
				max-width: calc(100vw - 2rem);
				max-height: 80vh;
				padding: 1.25rem 1.5rem 1.5rem;
				margin-inline: auto;
				border-width: 1px;
				border-radius: 14px;
				transform-origin: center;
			}
		}
	}
</style>
