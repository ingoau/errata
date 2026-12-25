import { renderSVG } from 'uqr';
import { z } from 'zod';
import { requireUser, requireWriter } from '#lib/server/actor.ts';
import { name, readBody } from '#lib/server/http.ts';
import { createDevice, listDevices } from '#lib/server/projects.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params }) =>
	Response.json({ devices: listDevices(requireUser(locals.actor), params.id) });

export const POST: RequestHandler = async ({ locals, params, request }) => {
	const actor = requireWriter(locals.actor);
	const body = await readBody(request, z.object({ name: name('device') }));
	const { device, code } = createDevice(actor, params.id, body.name);
	return Response.json({ device, code, qr: renderSVG(code, { border: 2 }) }, { status: 201 });
};
