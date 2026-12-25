import { error } from '@sveltejs/kit';
import { requireUser, requireWriter } from '#lib/server/actor.ts';
import {
	deleteAttachment,
	findAttachment,
	findSigned,
	serve,
	upload
} from '#lib/server/attachments.ts';
import { done } from '#lib/server/http.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params, request, url }) => {
	const row =
		findSigned(params.id, url.searchParams) ??
		findAttachment(requireUser(locals.actor), params.id);
	return serve(row, request);
};

/** The raw bytes of a file that a note or comment declared earlier. */
export const PUT: RequestHandler = async ({ locals: { actor }, params, request }) => {
	if (!actor) error(401, 'This connection code is not valid or was revoked');
	if (!actor.canWrite) error(403, 'This token is read-only');
	await upload(actor, params.id, request.body);
	return done();
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	await deleteAttachment(requireWriter(locals.actor), params.id);
	return done();
};
