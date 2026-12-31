<script lang="ts">
	import { CircleUserRound } from '@lucide/svelte';
	import { DropdownMenu } from 'bits-ui';
	import type { Snippet } from 'svelte';
	import { browser } from '$app/env';
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { authClient } from '#lib/auth-client.ts';
	import { feedback, writeFeedback } from '#lib/feedback.svelte.ts';
	import { shortcuts } from '#lib/shortcuts.ts';
	import Modal from './Modal.svelte';

	/** `narrow` is what small screens show, since there is no room for both next to each other. */
	let {
		narrow,
		side,
		children
	}: { narrow: 'side' | 'main' | 'both'; side?: Snippet; children: Snippet } = $props();

	const at = (path: string) => page.url.pathname.startsWith(path);

	let sidebar: HTMLElement;
	let main: HTMLElement;
	let helping = $state(false);

	/** Where the open item is in the sidebar's list, or was before it dropped out of the filter. */
	let position = -1;

	const rows = () => [...sidebar.querySelectorAll<HTMLAnchorElement>('.rows a')];

	function step(by: 1 | -1) {
		const links = rows();
		const current = links.findIndex((link) => link.ariaCurrent);
		// Once the open item is gone, the one after it has taken its place.
		const next = current >= 0 ? current + by : by > 0 ? Math.max(position, 0) : position - 1;
		const link = links[Math.min(next, links.length - 1)];
		if (link && !link.ariaCurrent) goto(link.href, { replace: current >= 0 || position >= 0 });
	}

	afterNavigate(({ from, to }) => {
		const links = rows();
		const current = links.findIndex((link) => link.ariaCurrent);
		if (current >= 0 || !to?.params?.id) position = current;
		links[current]?.scrollIntoView({ block: 'nearest' });
		if (from?.url.pathname === to?.url.pathname) return;
		main.scrollTop = 0;
		// So that Space and the arrow keys scroll what was just opened.
		if (document.activeElement === document.body) main.focus({ preventScroll: true });
	});

	const apple = browser && /Mac|iP/.test(navigator.platform);
	const keys: [string[], string][] = [
		[['J'], 'Next item'],
		[['K'], 'Previous item'],
		[['Enter'], 'Write a comment'],
		[[apple ? '⌘ Enter' : 'Ctrl Enter'], 'Submit note or comment'],
		[['1', '2', '3'], 'Set status: open, in progress, done'],
		[['N'], 'New note'],
		[['/'], 'Search'],
		[['Esc'], 'Leave field, or close note']
	];

	async function signOut() {
		await authClient.signOut();
		location.href = '/login';
	}
</script>

<svelte:window
	onkeydown={shortcuts({ j: () => step(1), k: () => step(-1), '?': () => (helping = true) })}
/>

<div class={['panes', narrow]}>
	<div class="side" bind:this={sidebar}>
		<header>
			<a class="brand" href="/notes">
				<img class="logo" src="/icon.svg" alt="" width="28" height="28" /> <span>errata</span>
			</a>
			<nav aria-label="Main">
				<a href="/notes" aria-current={at('/notes') ? 'page' : undefined}>Notes</a>
				<a href="/projects" aria-current={at('/projects') ? 'page' : undefined}>Projects</a>
			</nav>
			<DropdownMenu.Root>
				<DropdownMenu.Trigger class="button quiet icon" aria-label="Your account">
					<CircleUserRound size={22} />
				</DropdownMenu.Trigger>
				<DropdownMenu.Portal>
					<DropdownMenu.Content class="menu grow" sideOffset={4} align="end">
						<p class="who">
							<strong>{page.data.me.name}</strong>
							{#if page.data.me.role !== 'member'}<span class="muted small">{page.data.me.role}</span>{/if}
						</p>
						<DropdownMenu.Item class="menu-item" onSelect={() => goto('/settings')}>
							Settings
						</DropdownMenu.Item>
						<DropdownMenu.Item class="menu-item" onSelect={() => goto('/people')}>
							People
						</DropdownMenu.Item>
						<DropdownMenu.Item class="menu-item keyboard" onSelect={() => (helping = true)}>
							Keyboard shortcuts
						</DropdownMenu.Item>
						{#if feedback.enabled}
							<DropdownMenu.Item class="menu-item" onSelect={writeFeedback}>
								Note about Errata
							</DropdownMenu.Item>
						{/if}
						<DropdownMenu.Item class="menu-item" onSelect={signOut}>Sign out</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Portal>
			</DropdownMenu.Root>
		</header>
		{@render side?.()}
	</div>
	<main bind:this={main} tabindex="-1">{@render children()}</main>
</div>

<Modal bind:open={helping} title="Keyboard shortcuts">
	<dl>
		{#each keys as [names, action] (action)}
			<div>
				<dt>{#each names as name (name)}<kbd>{name}</kbd>{/each}</dt>
				<dd>{action}</dd>
			</div>
		{/each}
		{#if feedback.enabled}
			<div>
				<dt><kbd>{apple ? '⌥' : 'Alt'} Shift F</kbd></dt>
				<dd>Note about Errata</dd>
			</div>
		{/if}
	</dl>
</Modal>

<style>
	header {
		position: sticky;
		top: 0;
		z-index: 10;
		display: flex;
		align-items: center;
		gap: 1.1rem;
		height: var(--bar);
		padding: 0 0.95rem 0 1.25rem;
		background: inherit;
	}

	.brand {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		font-size: 1.125rem;
		font-weight: 600;
		letter-spacing: -0.03em;
		text-decoration: none;
	}

	nav {
		display: flex;
		gap: 0.15rem;
		margin-right: auto;
	}

	nav a {
		display: flex;
		align-items: center;
		min-height: 2.25rem;
		padding: 0 0.75rem;
		border-radius: 8px;
		color: var(--graphite);
		text-decoration: none;
	}

	nav a:hover {
		color: var(--ink);
	}

	nav a[aria-current] {
		background: var(--press);
		color: var(--ink);
		font-weight: 500;
	}

	.who {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.4rem 0.65rem 0.5rem;
	}

	main:focus {
		outline: none;
	}

	/* Phones have no use for it. */
	@media (hover: none) {
		:global(.menu-item.keyboard) {
			display: none;
		}
	}

	dl {
		display: grid;
		gap: 0.6rem;
	}

	dl > div {
		display: grid;
		grid-template-columns: 6rem minmax(0, 1fr);
		align-items: baseline;
		gap: 1rem;
	}

	dt {
		display: flex;
		gap: 0.25rem;
	}

	.panes > .side {
		background: var(--paper);
	}

	@media (max-width: 22rem) {
		.brand > span {
			display: none;
		}
	}

	@media (max-width: 59.99rem) {
		.panes.main > .side,
		.panes.side > main {
			display: none;
		}
	}

	@media (min-width: 60rem) {
		.panes {
			display: grid;
			grid-template-columns: 25rem minmax(0, 1fr);
			height: 100dvh;
		}

		.panes > .side,
		main {
			overflow-y: auto;
		}

		.panes > .side {
			background: var(--desk);
		}
	}
</style>
