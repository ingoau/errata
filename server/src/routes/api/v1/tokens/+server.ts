import { z } from 'zod';
import { requireSession } from '#lib/server/actor.ts';
import { name, readBody } from '#lib/server/http.ts';
import { createToken } from '#lib/server/people.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request }) => {
	const actor = requireSession(locals.actor);
	const body = await readBody(
		request,
		z.object({
			name: name('token'),
			projects: z.array(z.string()).min(1, 'Select at least one project').nullable(),
			canWrite: z.boolean()
		})
	);
	return Response.json(createToken(actor, body), { status: 201 });
};
