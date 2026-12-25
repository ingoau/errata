import { redirect } from '@sveltejs/kit';
import { isAdmin } from '#lib/server/actor.ts';
import { getConfig } from '#lib/server/config.ts';
import { listProjects } from '#lib/server/projects.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals: { actor }, url }) => {
	if (actor?.type !== 'session') {
		redirect(307, `/login?next=${encodeURIComponent(url.pathname + url.search)}`);
	}
	return {
		me: actor.user,
		admin: isAdmin(actor),
		mode: getConfig().auth.mode,
		projects: listProjects(actor)
	};
};
