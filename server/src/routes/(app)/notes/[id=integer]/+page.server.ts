import { requireUser } from '#lib/server/actor.ts';
import { getNote } from '#lib/server/notes.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, params }) => ({
	note: getNote(requireUser(locals.actor), params.id)
});
