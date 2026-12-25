import { requireAdmin } from '#lib/server/actor.ts';
import { invite } from '#lib/server/people.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ locals }) =>
	Response.json(invite(requireAdmin(locals.actor)), { status: 201 });
