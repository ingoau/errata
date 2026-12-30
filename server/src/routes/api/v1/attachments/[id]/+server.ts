import { z } from 'zod';
import { error } from '@sveltejs/kit';
import { requireActor, requireUser, requireWriter } from '#lib/server/actor.ts';
import {
	deleteAttachment,
	findAttachment,
	shareAttachment,
	serve,
	upload
} from '#lib/server/attachments.ts';
import { done, readBody } from '#lib/server/http.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params, request }) => {
	const row = findAttachment(requireUser(locals.actor), params.id);
	return serve(row, request);
};

/** The raw bytes of a file that a note or comment declared earlier. */
export const PUT: RequestHandler = async ({ locals, params, request }) => {
	const actor = requireActor(locals.actor, request);
	if (!actor.canWrite) error(403, 'This token is read-only');
	await upload(actor, params.id, request.body);
	return done();
};

/** PATCH changes visibility with JSON or atomically replaces the UTF-8 text body. */
export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	const actor = requireWriter(locals.actor);
	const type = request.headers.get('content-type')?.split(';')[0];
	if (type === 'text/plain' || type === 'application/octet-stream') {
		await upload(actor, params.id, request.body, true, request.headers.get('if-match'));
	} else {
		const { shared } = await readBody(request, z.object({ shared: z.boolean() }));
		shareAttachment(actor, params.id, shared);
	}
	return done();
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	await deleteAttachment(requireWriter(locals.actor), params.id);
	return done();
};
