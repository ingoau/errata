import { requireAdmin } from '#lib/server/actor.ts';
import { done } from '#lib/server/http.ts';
import { cancelInvite } from '#lib/server/people.ts';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = ({ locals, params }) => {
	requireAdmin(locals.actor);
	cancelInvite(params.id);
	return done();
};
