import type { Attachment } from './objects.ts';

/** Calls the REST API and turns failures into errors whose message can be shown as it is. */
export async function api<T = void>(method: string, path: string, body?: unknown): Promise<T> {
	const response = await fetch(`/api/v1/${path}`, {
		method,
		headers: { accept: 'application/json', 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	}).catch(() => {
		throw new Error('Could not reach the server. Check your connection and try again.');
	});
	if (response.status === 401) location.reload();
	const result = response.status === 204 ? undefined : await response.json().catch(() => null);
	if (!response.ok) throw new Error(result?.message ?? `Server returned ${response.status}`);
	return result as T;
}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export interface PendingFile {
	file: File;
	shared: boolean;
}

export const declare = (files: PendingFile[]) =>
	files.map(({ file, shared }) => ({
		id: crypto.randomUUID(),
		shared,
		name: file.name,
		type: file.type || 'application/octet-stream',
		size: file.size
	}));

/** Uploads files that were declared with a note or comment. */
export async function uploadAll(files: PendingFile[], declared: Pick<Attachment, 'id'>[]) {
	for (const [index, { file }] of files.entries()) {
		const response = await fetch(`/api/v1/attachments/${declared[index].id}`, {
			method: 'PUT',
			headers: { accept: 'application/json', 'content-type': 'application/octet-stream' },
			body: file
		});
		if (!response.ok) {
			const { message } = await response.json().catch(() => ({}));
			throw new Error(`Could not upload ${file.name}: ${message ?? response.status}`);
		}
	}
}

export function formatSize(bytes: number) {
	if (bytes < 1000) return `${bytes} bytes`;
	const units = ['kB', 'MB', 'GB'];
	let value = bytes / 1000;
	let unit = 0;
	while (value >= 1000 && unit < units.length - 1) {
		value /= 1000;
		unit++;
	}
	return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}
