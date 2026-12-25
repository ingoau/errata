import { redirect } from '@sveltejs/kit';
import { getConfig } from '#lib/server/config.ts';
import { hasOwner } from '#lib/server/auth.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	// An MCP client's authorization request arrives here with its own signed query string.
	const oauth = url.searchParams.has('sig');
	const next = url.searchParams.get('next') ?? '/';
	// Only ever continue to a page on this server.
	const target = new URL(next, url).origin === url.origin ? next : '/';
	const after = oauth ? `/api/auth/oauth2/authorize${url.search}` : target;
	if (locals.actor && !oauth) redirect(307, target);
	const { mode, oidc } = getConfig().auth;
	return {
		oauth,
		after,
		mode,
		provider: oidc?.name ?? null,
		unclaimed: mode === 'passkey' && !hasOwner(),
		failed: url.searchParams.has('error')
	};
};
