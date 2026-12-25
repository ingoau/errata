import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import { relaxOrigin } from './src/lib/server/node-request.ts';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter()
		}),
		{
			// In production cli.ts does this.
			name: 'relax-origin',
			configureServer(server) {
				server.middlewares.use((request, _, next) => {
					relaxOrigin(request, `http://${request.headers.host}`);
					next();
				});
			}
		}
	]
});
