<script lang="ts">
	import { levels, type Level, type LogLine } from '#lib/objects.ts';
	import Select from './Select.svelte';

	let { lines, until }: { lines: LogLine[]; until: number } = $props();

	let least = $state<Level>('debug');
	let search = $state('');

	const shown = $derived.by(() => {
		const wanted = levels.slice(levels.indexOf(least));
		const needle = search.trim().toLowerCase();
		return lines.filter(
			(line) => wanted.includes(line.level) && line.message.toLowerCase().includes(needle)
		);
	});

	// Newest last, so start at the end: that is where the problem usually is.
	const toEnd = (element: HTMLElement) => {
		element.scrollTop = element.scrollHeight;
	};

	const pad = (value: number, length = 2) => String(value).padStart(length, '0');
	const clock = (time: number) => {
		const date = new Date(time);
		return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
	};
	const before = (time: number) => `${((until - time) / 1000).toFixed(1)} s before the note`;
</script>

<div class="controls">
	<Select
		label="Level"
		bind:value={least}
		items={[
			{ value: 'debug', label: 'All levels' },
			{ value: 'info', label: 'Info and up' },
			{ value: 'warn', label: 'Warnings and errors' },
			{ value: 'error', label: 'Errors only' }
		]}
	/>
	<input type="search" placeholder="Find in logs" aria-label="Find in logs" bind:value={search} />
</div>

<!-- svelte-ignore a11y_no_noninteractive_tabindex (a scrollable region needs keyboard focus) -->
<div class="lines" role="region" tabindex="0" aria-label="Log lines" {@attach toEnd}>
	{#each shown as line, index (index)}
		<div class={['line', line.level]}>
			<span class="time" title={before(line.time)}>{clock(line.time)}</span>
			<span class="level">{line.level}</span>
			<span class="message">{#if line.source === 'app'}<b>app</b>{/if}{line.message}</span>
		</div>
	{:else}
		<p class="muted">No lines match.</p>
	{/each}
</div>

<style>
	.controls {
		display: flex;
		gap: 0.5rem;
		margin-bottom: 0.6rem;
	}

	.controls > :global(.select) {
		flex: none;
	}

	.lines {
		max-height: 30rem;
		padding: 0.5rem 0;
		overflow: auto;
		border-radius: 8px;
		background: var(--sheet);
		font: 0.8125rem/1.55 var(--mono);
		overscroll-behavior: contain;
	}

	.lines > p {
		padding: 0.25rem 0.9rem;
	}

	.line {
		display: grid;
		grid-template-columns: auto auto minmax(0, 1fr);
		gap: 0 0.75rem;
		padding: 0.1rem 0.9rem;
	}

	.time,
	.level {
		color: var(--graphite);
	}

	.level {
		min-width: 5ch;
	}

	.message {
		overflow-wrap: anywhere;
		white-space: pre-wrap;
	}

	.error {
		background: var(--red-wash);
	}

	.error .level {
		color: var(--red);
		font-weight: 700;
	}

	.warn .level {
		color: var(--amber);
		font-weight: 700;
	}

	b {
		padding: 0 0.35rem;
		margin-right: 0.5rem;
		border-radius: 3px;
		background: var(--press);
		font-weight: 500;
	}

	@media (max-width: 40rem) {
		.line {
			grid-template-columns: auto 1fr;
			padding-block: 0.25rem;
		}

		.message {
			grid-column: 1 / -1;
		}
	}
</style>
