import { requireUser } from '#lib/server/actor.ts';
import { getProject, listDevices } from '#lib/server/projects.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, params }) => {
	const actor = requireUser(locals.actor);
	return { project: getProject(actor, params.id), devices: listDevices(actor, params.id) };
};
