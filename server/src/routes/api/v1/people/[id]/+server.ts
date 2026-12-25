import { requireAdmin } from '#lib/server/actor.ts';
import { done } from '#lib/server/http.ts';
import { removePerson } from '#lib/server/people.ts';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = ({ locals, params }) => {
	removePerson(requireAdmin(locals.actor), params.id);
	return done();
};
