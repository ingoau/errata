import { requireSession } from '#lib/server/actor.ts';
import { done } from '#lib/server/http.ts';
import { disconnectApp } from '#lib/server/people.ts';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = ({ locals, params }) => {
	disconnectApp(requireSession(locals.actor), params.id);
	return done();
};
