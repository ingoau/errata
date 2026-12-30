<script lang="ts">
	import { untrack } from 'svelte';
	import { beforeNavigate, refreshAll } from '$app/navigation';
	import { Compartment, EditorState, Text } from '@codemirror/state';
	import { EditorView, keymap, lineNumbers } from '@codemirror/view';
	import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
	import { defaultHighlightStyle, LanguageDescription, syntaxHighlighting } from '@codemirror/language';
	import { languages } from '@codemirror/language-data';
	import { openSearchPanel, searchKeymap } from '@codemirror/search';
	import { oneDark } from '@codemirror/theme-one-dark';
	import { formatSize, messageOf } from '#lib/api.ts';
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
	let bom = '';
	let mixed = $state(false);
	let full = $state(false);
	let preview = $state(false);
	let base = '';
	let editingVersion = $state<string | null>(null);
	const version = $derived(editingVersion ?? file.version);

	beforeNavigate(({ cancel, willUnload }) => {
		if (!editing || view?.state.doc.eq(original)) return;
		if (willUnload || !confirm(`Discard unsaved changes to ${file.name}?`)) cancel();
	});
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

	// Build the document incrementally. CodeMirror lays out only the visible lines.
	async function load(signal: AbortSignal, expand: boolean) {
		problem = '';
		const large = file.size > 8 * 1024 * 1024;
		const response = await fetch(file.url, {
			signal,
			headers: large && !expand ? { range: 'bytes=0-262143' } : {}
		});
		if (!response.ok || !response.body) throw new Error(`Could not load ${file.name} (${response.status})`);
		const etag = response.headers.get('etag');
		if (!etag) throw new Error('Missing file version');
		const reader = response.body.pipeThrough(new TextDecoderStream('utf-8', { ignoreBOM: true })).getReader();
		let doc = Text.empty;
		let carry = '';
		let prefix = '';
		let first = true;
		let lineBreak = '';
		let different = false;
		for (;;) {
			const { value, done } = await reader.read();
			if (signal.aborted) return;
			let chunk = carry + (value ?? '');
			if (first) {
				first = false;
				if (chunk.startsWith('\uFEFF')) {
					prefix = '\uFEFF';
					chunk = chunk.slice(1);
				}
			}
			// CRLF can straddle two network chunks.
			carry = !done && chunk.endsWith('\r') ? '\r' : '';
			if (carry) chunk = chunk.slice(0, -1);
			lineBreak ||= chunk.match(/\r\n?|\n/)?.[0] ?? '';
			if (lineBreak && !different) different = /[\r\n]/.test(chunk.replaceAll(lineBreak, ''));
			if (chunk) doc = doc.append(Text.of(chunk.split(/\r\n?|\n/)));
			if (done) break;
		}
		preview = response.status === 206;
		mixed = different;
		separator = mixed ? '\n' : lineBreak || '\n';
		bom = prefix;
		base = etag;
		original = doc;
		view = new EditorView({ parent: host, state: createState(doc) });
		const match = LanguageDescription.matchFilename(languages, file.name);
		void highlight(match?.name ?? (/^\s*[{[]/.test(doc.sliceString(0, 256)) ? 'JSON' : ''));
	}

	$effect(() => {
		// Keep an in-progress edit pinned to its original version during dashboard refreshes.
		const revision = version;
		const expand = full;
		const controller = new AbortController();
		untrack(() => load(controller.signal, expand)).catch((error) => {
			if (!controller.signal.aborted && revision === version) problem = messageOf(error);
		});
		return () => {
			controller.abort();
			view?.destroy();
			view = undefined;
		};
	});

	function edit(enabled: boolean) {
		editing = enabled;
		editingVersion = enabled ? version : null;
		problem = '';
		if (!enabled) view!.setState(createState(original)); // Discard undo history as well.
		else {
			view!.dispatch({ effects: access.reconfigure(permissions(true)) });
			view!.focus();
		}
	}

	function contents(doc: Text) {
		const parts: string[] = [bom];
		for (let start = 0; start < doc.length;) {
			let end = Math.min(doc.length, start + 65536);
			// Never split a surrogate pair between Blob parts.
			if (end < doc.length && /[\uD800-\uDBFF]/.test(doc.sliceString(end - 1, end))) end++;
			parts.push(doc.sliceString(start, end, separator));
			start = end;
		}
		return new Blob(parts);
	}

	async function save() {
		saving = true;
		const editor = view!;
		editor.dispatch({ effects: access.reconfigure(permissions(false)) });
		try {
			const response = await fetch(file.url, {
				method: 'PATCH',
				headers: { 'content-type': 'text/plain;charset=UTF-8', accept: 'application/json', 'if-match': base },
				body: contents(editor.state.doc)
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
	{#if view && preview}
		<p class="notice">Preview of the first 256 KiB.
			<button class="button" onclick={() => (full = true)}>Load full text ({formatSize(file.size)})</button>
		</p>
	{/if}
	{#if editing && mixed}
		<p class="notice">This file uses mixed line endings. Saving will convert them to LF.</p>
	{/if}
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
			{#if file.mine && !preview}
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
	.notice, [role=alert] {
		padding: 0.6rem;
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
