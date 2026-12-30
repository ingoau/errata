import { countNotes, deleteNote, putNote, queuedNotes, readConnection } from './store.ts';
import type { Connection, Destination, NotePayload, QueuedNote, Target } from './types.ts';

export class SendError extends Error {
	/** The HTTP status, or 0 if the server could not be reached. */
	status: number;

	constructor(message: string, status: number) {
		super(message);
		this.status = status;
	}

	/** The server no longer accepts this device's code. */
	get disconnected() {
		return this.status === 401 || this.status === 403;
	}
}

async function call(
	{ server, token }: Connection,
	method: string,
	path: string,
	type?: string,
	body?: BodyInit
): Promise<Response> {
	const response = await fetch(`${server}/api/v1/${path}`, {
		method,
		body,
		credentials: 'omit',
		redirect: 'error',
		headers: {
			accept: 'application/json',
			authorization: `Bearer ${token}`,
			...(type && { 'content-type': type })
		}
	}).catch(() => {
		throw new SendError(`Could not reach ${new URL(server).host}`, 0);
	});
	if (!response.ok) {
		const problem = await response.json().catch(() => null);
		throw new SendError(
			problem?.message ?? `Server returned ${response.status}`,
			response.status
		);
	}
	return response;
}

/** Checks a connection code and finds out which project it belongs to. */
export async function lookUp(connection: Connection): Promise<Target> {
	const me = await (await call(connection, 'GET', 'me')).json();
	if (!me.projectId || !me.userId) throw new SendError('Expected an Errata device connection', 400);
	return {
		server: connection.server, projectId: me.projectId, userId: me.userId,
		project: me.project, device: me.device, maxAttachmentBytes: me.maxAttachmentBytes
	};
}

/** Sends one note, remembering each finished step so that a retry carries on from there. */
async function send(connection: Connection, item: QueuedNote) {
	if (!item.progress) {
		item.progress = { noteId: uuid(), created: false };
		for (const file of item.files) Object.assign(file, { id: uuid(), sent: false });
		await putNote(item);
	}
	const { progress } = item;
	if (!progress.created) {
		const payload: NotePayload = {
			...item.note,
			id: progress.noteId,
			attachments: item.files.map(({ id, shared, name, blob }) => ({
				id: id!,
				shared,
				name,
				type: blob.type || 'application/octet-stream',
				size: blob.size
			}))
		};
		await call(connection, 'POST', 'notes', 'application/json', JSON.stringify(payload));
		progress.created = true;
		await putNote(item);
	}
	for (const file of item.files) {
		if (file.sent) continue;
		try {
			await call(connection, 'PUT', `attachments/${file.id}`, 'application/octet-stream', file.blob);
		} catch (error) {
			// Somebody already deleted the note or this file, so there is nothing left to send.
			if (!(error instanceof SendError) || error.status !== 404) throw error;
		}
		file.sent = true;
		await putNote(item);
	}
	await deleteNote(item.id);
}

/** crypto.randomUUID only exists on HTTPS pages, and apps under test are often on plain HTTP. */
export function uuid() {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	bytes[6] = (bytes[6] & 0x0f) | 0x40;
	bytes[8] = (bytes[8] & 0x3f) | 0x80;
	const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
	return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

export function sameDestination(a: Destination, b: Destination) {
	return a.server === b.server && a.projectId === b.projectId && a.userId === b.userId;
}

let timer: ReturnType<typeof setTimeout> | undefined;
let delay = 0;

/** Tries again later, waiting longer each time up to five minutes. */
function retryLater() {
	delay = Math.min(delay ? delay * 2 : 15_000, 300_000);
	clearTimeout(timer);
	timer = setTimeout(() => void flush().catch(() => {}), delay);
}

/** Only one tab works on the queue at a time. */
const alone = async (work: () => Promise<unknown>) =>
	navigator.locks ? navigator.locks.request('errata-send', work) : work();

/** Gives up on a waiting note. One that is just being sent is sent first. */
export const discard = (id: string) => alone(() => deleteNote(id));

/**
 * Sends notes bound to the current destination. Throws the first problem it runs into, after arranging to
 * try again. Notes only ever leave the queue once the server has all of them.
 */
export async function flush(): Promise<void> {
	const connection = readConnection();
	if (!connection) throw new SendError('This browser is not connected to Errata', 401);
	let problem: unknown;
	const work = async () => {
		const notes = await queuedNotes();
		if (!notes.length) return;
		let destination: Target;
		try {
			destination = await lookUp(connection);
		} catch (error) {
			problem = error;
			return;
		}
		for (const item of notes) {
			if (!sameDestination(item.target, destination)) continue;
			try {
				await send(connection, item);
			} catch (error) {
				problem ??= error;
				// Without a connection the others would only fail as well.
				if (!(error instanceof SendError) || error.status === 0 || error.disconnected) break;
			}
		}
	};
	await alone(work);
	if (problem) {
		retryLater();
		throw problem;
	}
	delay = 0;
}

/** Picks up notes left over from an earlier visit, and again whenever the network is back. */
export async function resumeSending() {
	addEventListener('online', () => void flush().catch(() => {}));
	try {
		if (await countNotes()) await flush();
	} catch {
		// It stays in the queue, and flush has already arranged to try again.
	}
}
