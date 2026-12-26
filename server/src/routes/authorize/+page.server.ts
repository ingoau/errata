import { verifyOAuthQueryParams } from '@better-auth/oauth-provider';
import { error, redirect } from '@sveltejs/kit';
import { byline } from '#lib/server/actor.ts';
import { auth } from '#lib/server/auth.ts';
import { get } from '#lib/server/db.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (locals.actor?.type !== 'session') redirect(307, `/login${url.search}`);

	const signed = new Set(['sig', 'ba_param', ...url.searchParams.getAll('ba_param')]);
	const query = new URLSearchParams([...url.searchParams].filter(([key]) => signed.has(key)));
	const { secret } = await auth().$context;
	if (!(await verifyOAuthQueryParams(query.toString(), secret))) {
		error(400, 'This request has expired. Start again from your MCP client.');
	}

	const clientId = query.get('client_id') ?? '';
	const client = get<{ name: string | null }>(
		'select name from oauthClient where clientId = ? and coalesce(disabled, 0) = 0',
		clientId
	);
	if (!client) error(400, 'This MCP client is not registered. Start again from your MCP client.');

	// The name is whatever the client says it is, so also show where the answer goes.
	const redirectUri = new URL(query.get('redirect_uri') ?? 'about:blank');
	const local = ['localhost', '127.0.0.1', '[::1]'].includes(redirectUri.hostname);
	const name = client.name || 'Unnamed app';
	return {
		client: name,
		publisher: /^https:/.test(clientId) ? new URL(clientId).host : null,
		destination: local ? 'this computer' : redirectUri.host || redirectUri.href,
		me: locals.actor.user.name,
		byline: byline(locals.actor.user.name, name)
	};
};
