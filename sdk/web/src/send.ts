import { countNotes, deleteNote, putNote, queuedNotes, readConnection } from './store.ts';
import type { Connection, QueuedNote, Target } from './types.ts';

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
			problem?.message ?? `The server answered ${response.status}`,
			response.status
		);
	}
	return response;
}

/** Checks a connection code and finds out which project it belongs to. */
export async function lookUp(connection: Connection): Promise<Target> {
	const me = await (await call(connection, 'GET', 'me')).json();
	return { project: me.project, device: me.device, maxAttachmentBytes: me.maxAttachmentBytes };
}

/** Sends one note, remembering each finished step so that a retry carries on from there. */
async function send(connection: Connection, item: QueuedNote) {
	if (!item.created) {
		await call(connection, 'POST', 'notes', 'application/json', JSON.stringify(item.note));
		item.created = true;
		await putNote(item);
	}
	while (item.files.length) {
		const [{ id, blob }] = item.files;
		try {
			await call(connection, 'PUT', `attachments/${id}`, 'application/octet-stream', blob);
		} catch (error) {
			// Somebody already deleted the note or this file, so there is nothing left to send.
			if (!(error instanceof SendError) || error.status !== 404) throw error;
		}
		item.files.shift();
		await putNote(item);
	}
	await deleteNote(item.id);
}

let timer: ReturnType<typeof setTimeout> | undefined;
let delay = 0;

/** Tries again later, waiting longer each time up to five minutes. */
function retryLater() {
	delay = Math.min(delay ? delay * 2 : 15_000, 300_000);
	clearTimeout(timer);
	timer = setTimeout(() => void flush().catch(() => {}), delay);
}

/**
 * Sends everything that is waiting. Throws the first problem it runs into, after arranging to
 * try again. Notes only ever leave the queue once the server has all of them.
 */
export async function flush(): Promise<void> {
	const connection = readConnection();
	if (!connection) return;
	let problem: unknown;
	const work = async () => {
		for (const item of await queuedNotes()) {
			try {
				await send(connection, item);
			} catch (error) {
				problem ??= error;
				// Without a connection the others would only fail as well.
				if (!(error instanceof SendError) || error.status === 0 || error.disconnected) break;
			}
		}
	};
	// Only one tab sends at a time.
	if (navigator.locks) await navigator.locks.request('errata-send', work);
	else await work();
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
