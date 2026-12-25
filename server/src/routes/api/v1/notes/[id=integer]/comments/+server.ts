import { requireWriter } from '#lib/server/actor.ts';
import { readBody } from '#lib/server/http.ts';
import { addComment, newComment } from '#lib/server/notes.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, params, request }) => {
	const actor = requireWriter(locals.actor);
	const body = await readBody(request, newComment);
	addComment(actor, params.id, body);
	return Response.json({ id: body.id }, { status: 201 });
};
