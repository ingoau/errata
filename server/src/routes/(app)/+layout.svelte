<script lang="ts">
	import { CircleUserRound } from '@lucide/svelte';
	import { DropdownMenu } from 'bits-ui';
	import { goto, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { authClient } from '#lib/auth-client.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	const at = (path: string) => page.url.pathname.startsWith(path);

	// Notes arrive from other devices and agents, so keep what is on screen current.
	$effect(() => {
		const refresh = () => document.visibilityState === 'visible' && refreshAll();
		const timer = setInterval(refresh, 30_000);
		document.addEventListener('visibilitychange', refresh);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', refresh);
		};
	});

	async function signOut() {
		await authClient.signOut();
		location.href = '/login';
	}
</script>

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
					<strong>{data.me.name}</strong>
					{#if data.me.role !== 'member'}<span class="muted small">{data.me.role}</span>{/if}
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

{@render children()}

<style>
	header {
		position: sticky;
		top: 0;
		z-index: 10;
		display: flex;
		align-items: center;
		gap: clamp(0.75rem, 4vw, 1.75rem);
		height: var(--header);
		padding: 0 0.5rem 0 1.25rem;
		border-bottom: 1px solid var(--line);
		background: var(--paper);
	}

	:global(:root) {
		--header: 3.25rem;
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
		align-self: stretch;
		margin-right: auto;
	}

	nav a {
		display: flex;
		align-items: center;
		padding: 0 0.7rem;
		color: var(--graphite);
		text-decoration: none;
	}

	nav a:hover {
		color: var(--ink);
	}

	nav a[aria-current] {
		color: var(--ink);
		font-weight: 600;
		box-shadow: inset 0 -2px var(--blue);
	}

	.who {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.4rem 0.65rem 0.5rem;
		margin-bottom: 0.3rem;
		border-bottom: 1px solid var(--line);
	}
</style>
