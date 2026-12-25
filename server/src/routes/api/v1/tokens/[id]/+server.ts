import { requireSession } from '#lib/server/actor.ts';
import { done } from '#lib/server/http.ts';
import { deleteToken } from '#lib/server/people.ts';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = ({ locals, params }) => {
	deleteToken(requireSession(locals.actor), params.id);
	return done();
};
