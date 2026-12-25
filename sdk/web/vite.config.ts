import { svelte } from '@sveltejs/vite-plugin-svelte';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
	root: fileURLToPath(new URL('.', import.meta.url)),
	plugins: [svelte({ configFile: false, compilerOptions: { customElement: true, runes: true } })],
	build: {
		outDir: fileURLToPath(new URL('../../dist', import.meta.url)),
		emptyOutDir: true,
		sourcemap: true,
		target: 'es2022',
		lib: { entry: 'src/index.ts', formats: ['es'], fileName: 'index' },
		rolldownOptions: {
			output: {
				chunkFileNames: '[name].js',
				// Marks every source as third-party in the source maps, so that browser consoles
				// skip our console wrapper and link each message to the code that logged it.
				sourcemapIgnoreList: () => true
			}
		}
	}
});
