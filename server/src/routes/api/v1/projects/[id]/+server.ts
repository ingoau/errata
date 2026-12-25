import { requireAdmin, requireUser } from '#lib/server/actor.ts';
import { done } from '#lib/server/http.ts';
import { deleteProject, getProject } from '#lib/server/projects.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params }) =>
	Response.json({ project: getProject(requireUser(locals.actor), params.id) });

export const DELETE: RequestHandler = async ({ locals, params }) => {
	await deleteProject(requireAdmin(locals.actor), params.id);
	return done();
};
