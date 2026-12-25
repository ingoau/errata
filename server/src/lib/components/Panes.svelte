<script lang="ts">
	import { CircleUserRound } from '@lucide/svelte';
	import { DropdownMenu } from 'bits-ui';
	import type { Snippet } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { authClient } from '#lib/auth-client.ts';

	/** `narrow` is what small screens show, since there is no room for both next to each other. */
	let {
		narrow,
		side,
		children
	}: { narrow: 'side' | 'main' | 'both'; side?: Snippet; children: Snippet } = $props();

	const at = (path: string) => page.url.pathname.startsWith(path);

	async function signOut() {
		await authClient.signOut();
		location.href = '/login';
	}
</script>

<div class={['panes', narrow]}>
	<div class="side">
		<header>
			<a class="brand" href="/notes">Errata</a>
			<nav aria-label="Main">
				<a href="/notes" aria-current={at('/notes') ? 'page' : undefined}>Notes</a>
				<a href="/projects" aria-current={at('/projects') ? 'page' : undefined}>Projects</a>
			</nav>
			<DropdownMenu.Root>
				<DropdownMenu.Trigger class="button quiet icon" aria-label="Your account">
					<CircleUserRound size={22} />
				</DropdownMenu.Trigger>
				<DropdownMenu.Portal>
					<DropdownMenu.Content class="menu fade" sideOffset={4} align="end">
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
						<DropdownMenu.Item class="menu-item" onSelect={signOut}>Sign out</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Portal>
			</DropdownMenu.Root>
		</header>
		{@render side?.()}
	</div>
	<main>{@render children()}</main>
</div>

<style>
	header {
		position: sticky;
		top: 0;
		z-index: 10;
		display: flex;
		align-items: center;
		gap: 0.9rem;
		height: var(--bar);
		padding: 0 0.6rem 0 1.25rem;
		background: inherit;
	}

	.brand {
		color: var(--ink);
		font-size: 1.125rem;
		font-weight: 800;
		letter-spacing: -0.02em;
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
		padding: 0 0.7rem;
		border-radius: 6px;
		color: var(--graphite);
		text-decoration: none;
	}

	nav a:hover {
		color: var(--ink);
	}

	nav a[aria-current] {
		background: var(--press);
		color: var(--ink);
		font-weight: 600;
	}

	.who {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.4rem 0.65rem 0.5rem;
	}

	/* In the sidebar, fields and buttons lie on the background like paper on a desk. */
	.side {
		--field: var(--sheet);
		background: var(--paper);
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

		.side,
		main {
			overflow-y: auto;
		}

		.side {
			--field: light-dark(#ffffff, #1f262e);
			--button: var(--field);
			background: var(--desk);
		}
	}
</style>
