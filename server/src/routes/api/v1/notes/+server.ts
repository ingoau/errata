import { error } from '@sveltejs/kit';
import { requireUser } from '#lib/server/actor.ts';
import { check, readBody } from '#lib/server/http.ts';
import { createNote, listNotes, newNote, noteFilter } from '#lib/server/notes.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, url }) => {
	const actor = requireUser(locals.actor);
	const filter = check(Object.fromEntries(url.searchParams), noteFilter);
	return Response.json({ notes: listNotes(actor, filter) });
};

export const POST: RequestHandler = async ({ locals: { actor }, request }) => {
	if (!actor) error(401, 'This connection code is not valid or was revoked');
	if (!actor.canWrite) error(403, 'This token is read-only');
	const id = createNote(actor, await readBody(request, newNote));
	return Response.json({ id }, { status: 201 });
};
