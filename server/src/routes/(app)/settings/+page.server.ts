import { getAuthenticatorName } from '@better-auth/passkey';
import { requireSession } from '#lib/server/actor.ts';
import { mcpResource } from '#lib/server/auth.ts';
import { getConfig } from '#lib/server/config.ts';
import { all } from '#lib/server/db.ts';
import { listApps, listTokens } from '#lib/server/people.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const actor = requireSession(locals.actor);
	const passkeys =
		getConfig().auth.mode === 'passkey'
			? all<{ id: string; name: string | null; aaguid: string | null; createdAt: string }>(
					'select id, name, aaguid, createdAt from passkey where userId = ? order by createdAt',
					actor.user.id
				).map(({ id, name, aaguid, createdAt }) => ({
					id,
					name: name || getAuthenticatorName(aaguid) || 'Passkey',
					createdAt
				}))
			: null;
	return { passkeys, tokens: listTokens(actor), apps: listApps(actor), mcpUrl: mcpResource() };
};
