<script lang="ts">
	import { page } from '$app/state';
</script>

<svelte:head><title>{page.status} – Errata</title></svelte:head>

<main class="page stack">
	<h1>{page.status === 404 ? 'There is nothing here' : 'Something went wrong'}</h1>
	<p>{page.error?.message}</p>
	<a class="button" href="/">Go to your notes</a>
</main>
