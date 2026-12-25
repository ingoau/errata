<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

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
</script>

{@render children()}
