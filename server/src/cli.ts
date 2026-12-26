import { createServer } from 'node:http';
import { getConfig } from './lib/server/config.ts';
import { get } from './lib/server/db.ts';
import { createLink } from './lib/server/links.ts';
import { relaxOrigin } from './lib/server/node-request.ts';

async function serve() {
	const { url, port } = getConfig();
	// Read by SvelteKit's Node adapter. Upload sizes are limited in attachments.ts instead.
	process.env.ORIGIN = url;
	process.env.BODY_SIZE_LIMIT = 'Infinity';
	const { handler } = await import(new URL('./handler.js', import.meta.url).href);
	const server = createServer((request, response) => {
		relaxOrigin(request, url);
		handler(request, response);
	});
	// Large recordings over a slow connection can take longer than Node's five minute default.
	server.requestTimeout = 0;
	server.listen(port, () => console.log(`Errata is running at ${url} (listening on port ${port})`));
	for (const signal of ['SIGINT', 'SIGTERM'] as const) {
		process.on(signal, () => {
			server.close(() => process.exit());
			server.closeIdleConnections();
			setTimeout(() => process.exit(), 5000).unref();
		});
	}
}

function ownerLink() {
	if (getConfig().auth.mode !== 'passkey') {
		throw new Error(
			'Owner links only work in passkey mode. In OIDC mode, manage access in your identity provider.'
		);
	}
	const owner = get<{ id: string; name: string }>(
		`select id, name from user where role = 'owner' and removedAt is null`
	);
	if (!owner) {
		console.log('This server has no owner yet. Open this link to claim it:\n');
		console.log(`  ${createLink('setup').url}\n`);
		return;
	}
	console.log(`Open this link within 24 hours to add a new passkey for ${owner.name}:\n`);
	console.log(`  ${createLink('recover', { userId: owner.id }).url}\n`);
}

const command = process.argv[2] ?? 'serve';
try {
	if (command === 'serve') await serve();
	else if (command === 'owner-link') ownerLink();
	else {
		console.log(`Usage:
  errata serve        Start the server (default)
  errata owner-link   Print a one-time link to claim the server or add an owner passkey`);
		process.exitCode = command === 'help' || command === '--help' ? 0 : 1;
	}
} catch (error) {
	console.error(error instanceof Error ? error.message : error);
	process.exitCode = 1;
}
