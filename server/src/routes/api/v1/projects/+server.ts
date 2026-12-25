import { z } from 'zod';
import { requireUser, requireWriter } from '#lib/server/actor.ts';
import { name, readBody } from '#lib/server/http.ts';
import { createProject, listProjects } from '#lib/server/projects.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals }) =>
	Response.json({ projects: listProjects(requireUser(locals.actor)) });

export const POST: RequestHandler = async ({ locals, request }) => {
	const actor = requireWriter(locals.actor);
	const body = await readBody(request, z.object({ name: name('project') }));
	return Response.json({ project: createProject(actor, body.name) }, { status: 201 });
};
