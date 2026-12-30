import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { building } from '$app/env';
import { getMigrations } from 'better-auth/db/migration';
import { resolveActor } from '#lib/server/actor.ts';
import { auth, hasOwner } from '#lib/server/auth.ts';
import { getConfig } from '#lib/server/config.ts';
import { db } from '#lib/server/db.ts';
import { createLink } from '#lib/server/links.ts';
import { startRechecking } from '#lib/server/oidc.ts';

export const init: ServerInit = async () => {
	if (building) return;
	const config = getConfig();
	db();
	const { runMigrations } = await getMigrations(auth().options);
	await runMigrations();

	if (config.auth.mode === 'oidc') {
		startRechecking();
	} else if (!hasOwner()) {
		const { url } = createLink('setup');
		console.log(`\nThis server has no owner yet. Open this link to claim it:\n\n  ${url}\n`);
	}
};

/**
 * Other sites may call the API and the OAuth endpoints, because apps send notes from their own
 * origin. Cookies are never allowed along, so this only ever works with a token.
 */
const cors = {
	'access-control-allow-origin': '*',
	'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE',
	'access-control-allow-headers':
		'Authorization, Content-Type, If-Match, Mcp-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id, Last-Event-Id',
	'access-control-expose-headers': 'WWW-Authenticate, ETag',
	'access-control-max-age': '86400'
};
const crossOrigin = /^\/(api\/v1\/|mcp$|\.well-known\/|api\/auth\/oauth2\/(token|register|revoke)$|api\/auth\/jwks$)/;

export const handle: Handle = async ({ event, resolve }) => {
	const { pathname, origin } = event.url;
	const allowCors = crossOrigin.test(pathname);
	if (allowCors && event.request.method === 'OPTIONS') {
		return new Response(null, { status: 204, headers: cors });
	}

	let response: Response;
	if (pathname.startsWith('/api/auth/') || pathname.startsWith('/.well-known/')) {
		response = await auth().handler(event.request);
	} else {
		event.locals.actor =
			building || pathname === '/mcp' ? null : await resolveActor(event.request, origin);
		response = await resolve(event);
	}

	// Note payloads and counts depend on the viewer and on current file sharing.
	if (pathname.startsWith('/api/v1/notes') || pathname.startsWith('/notes')) {
		response.headers.set('cache-control', 'private, no-store');
	}

	if (allowCors) {
		response = new Response(response.body, response);
		for (const [name, value] of Object.entries(cors)) response.headers.set(name, value);
	} else {
		response.headers.set('x-frame-options', 'DENY');
		response.headers.set('referrer-policy', 'same-origin');
	}
	return response;
};

export const handleError: HandleServerError = ({ kind, error }) => {
	if (kind === 'unknown') console.error(error);
};
