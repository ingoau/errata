<script lang="ts">
	import { goto, refreshAll } from '$app/navigation';
	import { api } from '#lib/api.ts';
	import type { Project } from '#lib/objects.ts';
	import NameForm from './NameForm.svelte';

	let { oncreated }: { oncreated?: () => void } = $props();

	async function create(name: string) {
		const { project } = await api<{ project: Project }>('POST', 'projects', { name });
		oncreated?.();
		await refreshAll();
		await goto(`/projects/${project.id}`);
	}
</script>

<NameForm label="Project name" placeholder="My app" action="Create project" onsubmit={create} />
