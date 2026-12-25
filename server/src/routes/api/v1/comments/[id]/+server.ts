import { requireWriter } from '#lib/server/actor.ts';
import { done } from '#lib/server/http.ts';
import { deleteComment } from '#lib/server/notes.ts';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = async ({ locals, params }) => {
	await deleteComment(requireWriter(locals.actor), params.id);
	return done();
};
