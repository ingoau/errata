<script lang="ts">
	import { page } from '$app/state';
	import Panes from '#lib/components/Panes.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const links = [
		['/settings', 'Settings'],
		['/people', 'People']
	];
</script>

{#snippet side()}
	<nav aria-label="Account">
		<ul class="rows">
			{#each links as [href, label] (href)}
				<li>
					<a {href} aria-current={page.url.pathname === href ? 'page' : undefined}>{label}</a>
				</li>
			{/each}
		</ul>
	</nav>
{/snippet}

<Panes {side} narrow="both">{@render children()}</Panes>

<style>
	a[aria-current] {
		font-weight: 600;
	}

	@media (max-width: 59.99rem) {
		ul {
			display: flex;
		}
	}
</style>
