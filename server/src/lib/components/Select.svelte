<script lang="ts" generics="T extends string">
	import { Check, ChevronDown } from '@lucide/svelte';
	import { Select } from 'bits-ui';

	interface Props {
		label: string;
		value: T;
		items: { value: T; label: string }[];
		onchange?: (value: T) => void;
	}
	let { label, value = $bindable(), items, onchange }: Props = $props();

	const current = $derived(items.find((item) => item.value === value)?.label ?? label);
</script>

<Select.Root
	type="single"
	{items}
	bind:value={
		() => value,
		(next) => {
			value = next as T;
			onchange?.(value);
		}
	}
>
	<Select.Trigger class="button select" aria-label="{label}: {current}">
		<span>{current}</span>
		<ChevronDown size={16} />
	</Select.Trigger>
	<Select.Portal>
		<Select.Content class="menu grow" sideOffset={4} align="start">
			<Select.Viewport>
				{#each items as item (item.value)}
					<Select.Item class="menu-item" value={item.value} label={item.label}>
						{#snippet children({ selected })}
							<span>{item.label}</span>
							{#if selected}<Check size={16} />{/if}
						{/snippet}
					</Select.Item>
				{/each}
			</Select.Viewport>
		</Select.Content>
	</Select.Portal>
</Select.Root>

<style>
	:global {
		.select {
			justify-content: space-between;
			min-width: 0;
			padding-inline: 0.8rem;
			font-weight: 400;
		}

		.select > svg {
			flex: none;
			color: var(--graphite);
		}

		@media (prefers-reduced-motion: no-preference) {
			.select > svg {
				transition: rotate 0.18s;
			}
		}

		.select[data-state='open'] > svg {
			rotate: 0.5turn;
		}

		.select > span {
			overflow: hidden;
			text-overflow: ellipsis;
		}

		.menu {
			--grow-from: 0.85;

			z-index: 30;
			min-width: max(11rem, var(--bits-select-anchor-width, 0px));
			max-width: calc(100vw - 1rem);
			max-height: min(24rem, var(--bits-select-content-available-height, 24rem));
			padding: 0.3rem;
			overflow-y: auto;
			border: 1px solid var(--line);
			border-radius: 10px;
			background: var(--paper);
			box-shadow: 0 8px 28px rgb(0 0 0 / 0.16);
			outline: none;
			transform-origin: var(
				--bits-select-content-transform-origin,
				var(--bits-dropdown-menu-content-transform-origin)
			);
		}

		.menu-item {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: 0.75rem;
			width: 100%;
			min-height: 2.5rem;
			padding: 0.35rem 0.65rem;
			border: 0;
			border-radius: 7px;
			background: none;
			color: inherit;
			text-align: left;
			text-decoration: none;
			cursor: pointer;
			outline: none;
		}

		.menu-item > svg {
			flex: none;
		}

		.menu-item[data-highlighted] {
			background: var(--press);
		}

		.menu-item.danger {
			color: var(--red);
		}

		@media (min-width: 700px) {
			.menu-item {
				min-height: 2.125rem;
			}
		}
	}
</style>
