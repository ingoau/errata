<script lang="ts">
	import { onMount } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { Compartment, EditorState, type Text } from '@codemirror/state';
	import { EditorView, keymap, lineNumbers } from '@codemirror/view';
	import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
	import { defaultHighlightStyle, LanguageDescription, syntaxHighlighting } from '@codemirror/language';
	import { languages } from '@codemirror/language-data';
	import { openSearchPanel, searchKeymap } from '@codemirror/search';
	import { oneDark } from '@codemirror/theme-one-dark';
	import { messageOf } from '#lib/api.ts';
	import type { Attachment } from '#lib/objects.ts';

	let { file }: { file: Attachment } = $props();
	let host: HTMLDivElement;
	let view = $state.raw<EditorView>();
	let editing = $state(false);
	let saving = $state(false);
	let wrap = $state(false);
	let problem = $state('');
	let language = $state('');
	let original: Text;
	let separator = '\n';
	const wrapping = new Compartment();
	const syntax = new Compartment();
	const access = new Compartment();
	const permissions = (edit: boolean) => [
		EditorState.readOnly.of(!edit),
		EditorView.editable.of(edit)
	];

	function createState(doc: string | Text) {
		return EditorState.create({
			doc,
			extensions: [
				lineNumbers(), history(), keymap.of([...searchKeymap, ...defaultKeymap, ...historyKeymap]),
				wrapping.of(wrap ? EditorView.lineWrapping : []),
				syntax.of(languages.find((item) => item.name === language)?.support ?? []),
				access.of(permissions(false)),
				EditorView.contentAttributes.of({ 'aria-label': file.name, tabindex: '0' }),
				matchMedia('(prefers-color-scheme: dark)').matches
					? oneDark : syntaxHighlighting(defaultHighlightStyle)
			]
		});
	}

	async function highlight(name: string) {
		language = name;
		try {
			const support = await languages.find((item) => item.name === name)?.load();
			if (language === name) view?.dispatch({ effects: syntax.reconfigure(support ?? []) });
		} catch (error) {
			problem = messageOf(error);
		}
	}

	onMount(() => {
		const controller = new AbortController();
		async function load() {
			const response = await fetch(file.url, { signal: controller.signal });
			if (!response.ok) throw new Error(`Could not load ${file.name} (${response.status})`);
			const value = await response.text();
			if (controller.signal.aborted) return;
			separator = value.match(/\r\n?|\n/)?.[0] ?? '\n';
			view = new EditorView({ parent: host, state: createState(value) });
			original = view.state.doc;
			const match = LanguageDescription.matchFilename(languages, file.name);
			void highlight(match?.name ?? (/^\s*[{[]/.test(value) ? 'JSON' : ''));
		}
		load().catch((error) => (problem = messageOf(error)));
		return () => {
			controller.abort();
			view?.destroy();
		};
	});

	function edit(enabled: boolean) {
		editing = enabled;
		problem = '';
		if (!enabled) view!.setState(createState(original)); // Discard undo history as well.
		else {
			view!.dispatch({ effects: access.reconfigure(permissions(true)) });
			view!.focus();
		}
	}

	async function save() {
		saving = true;
		const editor = view!;
		editor.dispatch({ effects: access.reconfigure(permissions(false)) });
		try {
			const response = await fetch(file.url, {
				method: 'PATCH',
				headers: { 'content-type': 'text/plain;charset=UTF-8', accept: 'application/json' },
				body: editor.state.doc.toString().replaceAll('\n', separator)
			});
			if (!response.ok) throw new Error((await response.json()).message ?? 'Could not save');
			original = editor.state.doc;
			edit(false);
			await refreshAll();
		} catch (error) {
			if (editing) editor.dispatch({ effects: access.reconfigure(permissions(true)) });
			problem = messageOf(error);
		} finally {
			saving = false;
		}
	}
</script>

<div class="viewer">
	{#if view}
		<div class="tools">
			<button class="button quiet" onclick={() => openSearchPanel(view!)}>Find</button>
			<label><input type="checkbox" bind:checked={wrap} onchange={() =>
				view!.dispatch({ effects: wrapping.reconfigure(wrap ? EditorView.lineWrapping : []) })
			} /> Word wrap</label>
			<select aria-label="Syntax highlighting" value={language} onchange={(event) => highlight(event.currentTarget.value)}>
				<option value="">Plain text</option>
				{#each languages as item}
					<option value={item.name}>{item.name}</option>
				{/each}
			</select>
			{#if file.mine}
				{#if editing}
					<button class="button quiet" disabled={saving} onclick={() => edit(false)}>Cancel</button>
					<button class="button primary" disabled={saving} onclick={save}>Save changes</button>
				{:else}
					<button class="button" onclick={() => edit(true)}>Edit text</button>
				{/if}
			{/if}
		</div>
	{:else if !problem}
		<p>Loading text…</p>
	{/if}
	{#if problem}<p role="alert">{problem}</p>{/if}
	<div bind:this={host}></div>
</div>

<style>
	.viewer {
		flex: 0 0 100%;
		min-width: 0;
		border: 1px solid var(--line);
		border-radius: 8px;
		overflow: hidden;
		font-size: var(--small);
	}
	.tools {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.6rem;
		padding: 0.5rem;
		background: var(--sheet);
	}
	select {
		max-width: 10rem;
		min-width: 0;
		margin-right: auto;
	}
	.tools label {
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}
	.viewer :global(.cm-scroller) {
		max-height: min(60vh, 32rem);
		font-family: var(--mono);
	}
</style>
