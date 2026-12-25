<script lang="ts">
	let { value, never = 'never' }: { value: number | string | null; never?: string } = $props();

	const date = $derived(value === null ? null : new Date(value));

	function relative(date: Date) {
		const minutes = Math.round((Date.now() - date.getTime()) / 60_000);
		if (minutes < 1) return 'just now';
		if (minutes < 60) return `${minutes} min ago`;
		if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h ago`;
		if (minutes < 7 * 24 * 60) {
			const days = Math.round(minutes / (24 * 60));
			return days === 1 ? 'yesterday' : `${days} days ago`;
		}
		return date.toLocaleDateString(undefined, {
			day: 'numeric',
			month: 'short',
			year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric'
		});
	}
</script>

{#if date}
	<time datetime={date.toISOString()} title={date.toLocaleString()}>{relative(date)}</time>
{:else}
	{never}
{/if}

<style>
	time {
		white-space: nowrap;
	}
</style>
