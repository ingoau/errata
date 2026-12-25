import { z } from 'zod';
import { statuses } from '#lib/objects.ts';
import { requireUser, requireWriter } from '#lib/server/actor.ts';
import { done, readBody } from '#lib/server/http.ts';
import { deleteNote, getNote, setStatus } from '#lib/server/notes.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params }) =>
	Response.json({ note: getNote(requireUser(locals.actor), params.id) });

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	const actor = requireWriter(locals.actor);
	const { status } = await readBody(request, z.object({ status: z.enum(statuses) }));
	setStatus(actor, params.id, status);
	return done();
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	await deleteNote(requireWriter(locals.actor), params.id);
	return done();
};
