import { requireAdmin } from '#lib/server/actor.ts';
import { done } from '#lib/server/http.ts';
import { transferOwnership } from '#lib/server/people.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ locals, params }) => {
	transferOwnership(requireAdmin(locals.actor), params.id);
	return done();
};
