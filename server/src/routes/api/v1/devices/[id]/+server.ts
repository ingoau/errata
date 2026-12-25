import { requireWriter } from '#lib/server/actor.ts';
import { done } from '#lib/server/http.ts';
import { revokeDevice } from '#lib/server/projects.ts';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = ({ locals, params }) => {
	revokeDevice(requireWriter(locals.actor), params.id);
	return done();
};
