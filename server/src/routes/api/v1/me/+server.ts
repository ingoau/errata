import { error } from '@sveltejs/kit';
import { maxSize } from '#lib/server/attachments.ts';
import { getProject } from '#lib/server/projects.ts';
import type { RequestHandler } from './$types';

/** Lets an SDK check a connection code and show where notes will go. */
export const GET: RequestHandler = ({ locals: { actor } }) => {
	if (!actor) error(401, 'This connection code is not valid or was revoked');
	return Response.json({
		user: actor.user.name,
		device: actor.device?.name ?? null,
		project: actor.device ? getProject(actor, actor.projects![0]).name : null,
		canWrite: actor.canWrite,
		maxAttachmentBytes: maxSize()
	});
};
