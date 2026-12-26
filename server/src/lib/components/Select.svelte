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
	}
</style>
