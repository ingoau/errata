<script lang="ts">
	import { FileDown, LoaderCircle, X } from '@lucide/svelte';
	import { Dialog } from 'bits-ui';
	import { refreshAll } from '$app/navigation';
	import { api, formatSize } from '#lib/api.ts';
	import type { Attachment } from '#lib/objects.ts';
	import Confirm from './Confirm.svelte';

	let { files }: { files: Attachment[] } = $props();

	const isImage = (file: Attachment) => /^image\/(png|jpeg|gif|webp|avif)$/.test(file.type);
	const media = $derived(
		files.filter((file) => file.uploaded && (isImage(file) || file.type.startsWith('video/')))
	);
	const others = $derived(files.filter((file) => !media.includes(file)));

	let toDelete = $state<Attachment | null>(null);
</script>

{#snippet remove(file: Attachment)}
	{#if file.mine}
		<button class="delete small" onclick={() => (toDelete = file)}>
			Delete<span class="visually-hidden"> {file.name}</span>
		</button>
	{/if}
{/snippet}

{#if media.length}
	<div class="media">
		{#each media as file (file.id)}
			<figure>
				{#if isImage(file)}
					<Dialog.Root>
						<Dialog.Trigger class="thumbnail" aria-label="View {file.name}">
							<img src={file.url} alt={file.kind === 'screenshot' ? 'Screenshot' : file.name} />
						</Dialog.Trigger>
						<Dialog.Portal>
							<Dialog.Overlay class="modal-overlay lightbox-overlay fade" />
							<Dialog.Content class="lightbox fade" aria-label={file.name}>
								<Dialog.Close class="lightbox-close" aria-label="Close"><X size={22} /></Dialog.Close>
								<img src={file.url} alt={file.name} />
							</Dialog.Content>
						</Dialog.Portal>
					</Dialog.Root>
				{:else}
					<!-- svelte-ignore a11y_media_has_caption (a screen recording somebody attached) -->
					<video src={file.url} controls preload="metadata" playsinline></video>
				{/if}
				<figcaption class="small muted">
					<a href={file.url} download={file.name}>
						{file.kind === 'screenshot' ? 'Screenshot' : file.name}
					</a>
					{@render remove(file)}
				</figcaption>
			</figure>
		{/each}
	</div>
{/if}

{#if others.length}
	<ul>
		{#each others as file (file.id)}
			<li>
				{#if file.uploaded}
					<FileDown size={18} />
					<a href={file.url} download={file.name}>{file.name}</a>
				{:else}
					<LoaderCircle size={18} />
					<span>{file.name}</span>
				{/if}
				<span class="muted small">
					{formatSize(file.size)}{file.uploaded ? '' : ', still uploading from the device'}
				</span>
				{@render remove(file)}
			</li>
		{/each}
	</ul>
{/if}

<Confirm
	bind:open={() => toDelete !== null, (open) => !open && (toDelete = null)}
	title="Delete this file?"
	description="{toDelete?.name} will be removed for everyone. This cannot be undone."
	action="Delete file"
	onconfirm={async () => {
		await api('DELETE', `attachments/${toDelete!.id}`);
		await refreshAll();
	}}
/>

<style>
	.media {
		display: flex;
		flex-wrap: wrap;
		align-items: start;
		gap: 1rem;
	}

	figure {
		display: grid;
		gap: 0.35rem;
		max-width: 100%;
	}

	figure :global(.thumbnail) {
		padding: 0;
		overflow: hidden;
		border: 1px solid var(--line);
		border-radius: 6px;
		background: var(--sheet);
		cursor: zoom-in;
	}

	figure :global(.thumbnail img),
	video {
		max-height: 24rem;
	}

	video {
		border-radius: 6px;
		background: #000;
	}

	figcaption {
		display: flex;
		gap: 0.75rem;
	}

	figcaption a {
		overflow: hidden;
		color: inherit;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	li {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		min-height: 2.25rem;
	}

	li > a,
	li > span:first-of-type {
		overflow-wrap: anywhere;
	}

	.delete {
		padding: 0;
		border: 0;
		background: none;
		color: var(--graphite);
		text-decoration: underline;
		cursor: pointer;
	}

	:global {
		.lightbox-overlay {
			background: rgb(5 9 14 / 0.88);
		}

		.lightbox {
			position: fixed;
			inset: 0;
			z-index: 21;
			display: grid;
			place-items: center;
			padding: 1rem;
			overflow: auto;
			outline: none;
			pointer-events: none;
		}

		.lightbox > * {
			pointer-events: auto;
		}

		.lightbox img {
			max-height: calc(100dvh - 2rem);
		}

		.lightbox-close {
			position: fixed;
			top: 0.75rem;
			right: 0.75rem;
			display: grid;
			place-items: center;
			width: 2.75rem;
			height: 2.75rem;
			border: 0;
			border-radius: 50%;
			background: rgb(20 28 36 / 0.85);
			color: #fff;
			cursor: pointer;
		}
	}
</style>
