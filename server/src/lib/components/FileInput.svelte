<script lang="ts">
	import { Paperclip, X } from '@lucide/svelte';
	import { on } from 'svelte/events';
	import { formatSize } from '#lib/api.ts';

	let { files = $bindable() }: { files: File[] } = $props();

	/** Whatever is pasted into the form around this gets attached too, such as a screenshot. */
	const paste = (label: HTMLElement) =>
		on(label.closest('form')!, 'paste', ({ clipboardData }) => {
			files.push(...(clipboardData?.files ?? []));
		});
</script>

{#if files.length}
	<ul>
		{#each files as file, index (file)}
			<li>
				<span>{file.name}</span>
				<span class="muted small">{formatSize(file.size)}</span>
				<button
					type="button"
					class="button quiet icon"
					aria-label="Remove {file.name}"
					onclick={() => files.splice(index, 1)}
				>
					<X size={16} />
				</button>
			</li>
		{/each}
	</ul>
{/if}
<label class="button" {@attach paste}>
	<Paperclip size={16} /> Attach files
	<input
		class="visually-hidden"
		type="file"
		multiple
		onchange={({ currentTarget }) => {
			files.push(...(currentTarget.files ?? []));
			currentTarget.value = '';
		}}
	/>
</label>

<style>
	ul {
		flex-basis: 100%;
		width: 100%;
	}

	li {
		display: flex;
		align-items: center;
		gap: 0.6rem;
	}

	li > span:first-child {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	li button {
		margin-left: auto;
	}

	label:focus-within {
		outline: 2px solid var(--ink);
		outline-offset: 2px;
	}
</style>
