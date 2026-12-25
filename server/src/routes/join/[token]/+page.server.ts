import { getConfig } from '#lib/server/config.ts';
import { get } from '#lib/server/db.ts';
import { findLink } from '#lib/server/links.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, locals, setHeaders }) => {
	setHeaders({ 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' });
	const link = getConfig().auth.mode === 'passkey' ? findLink(params.token) : undefined;
	if (!link) return { kind: null };
	return {
		kind: link.kind,
		signedInAs: locals.actor?.user.name ?? null,
		name: link.user_id
			? (get<{ name: string }>('select name from user where id = ?', link.user_id)?.name ?? null)
			: null
	};
};
