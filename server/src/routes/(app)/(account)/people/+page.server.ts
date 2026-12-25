import { requireSession } from '#lib/server/actor.ts';
import { canManagePeople, listInvites, listPeople } from '#lib/server/people.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const actor = requireSession(locals.actor);
	const canManage = canManagePeople(actor);
	return { people: listPeople(actor), canManage, invites: canManage ? listInvites() : [] };
};
