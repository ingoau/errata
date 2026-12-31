<script lang="ts">
	import { onMount } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { feedback, startFeedback, writeFeedback } from '#lib/feedback.svelte.ts';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	onMount(startFeedback);

	function shortcut(event: KeyboardEvent) {
		if (feedback.enabled && event.altKey && event.shiftKey && event.code === 'KeyF') {
			event.preventDefault();
			void writeFeedback();
		}
	}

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

<svelte:window onkeydown={shortcut} onstorage={startFeedback} />

{@render children()}
