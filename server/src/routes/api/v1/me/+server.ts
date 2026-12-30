import { requireActor } from '#lib/server/actor.ts';
import { maxSize } from '#lib/server/attachments.ts';
import { getProject } from '#lib/server/projects.ts';
import type { RequestHandler } from './$types';

/** Lets an SDK check a connection code and show where notes will go. */
export const GET: RequestHandler = ({ locals, request }) => {
	const actor = requireActor(locals.actor, request);
	return Response.json({
		user: actor.user.name,
		userId: actor.user.id,
		projectId: actor.device ? actor.projects![0] : null,
		device: actor.device?.name ?? null,
		project: actor.device ? getProject(actor, actor.projects![0]).name : null,
		canWrite: actor.canWrite,
		maxAttachmentBytes: maxSize()
	});
};
