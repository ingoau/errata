import { createReadStream, createWriteStream, renameSync } from 'node:fs';
import { open, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { error } from '@sveltejs/kit';
import { z } from 'zod';
import type { Attachment } from '#lib/objects.ts';
import { canSeeProject, type Actor } from './actor.ts';
import { getConfig } from './config.ts';
import { all, get, run } from './db.ts';
import { newId } from './secrets.ts';

/**
 * Notes and comments first declare their attachments, then each file is uploaded on its own.
 * That keeps large recordings out of memory, lets an SDK resume after losing its connection,
 * and shows a file that is still on its way as missing instead of silently leaving it out.
 */
export const declaration = z.object({
	id: z.uuid().transform((id) => id.toLowerCase()),
	shared: z.boolean().default(false),
	name: z.string().transform((name) => name.trim().slice(-255) || 'file'),
	type: z
		.string()
		.default('')
		.transform((type) => (type.length > 255 ? '' : type) || 'application/octet-stream'),
	size: z.int().nonnegative()
});
export type Declaration = z.output<typeof declaration>;

const filePath = (id: string) => join(getConfig().data_dir, 'attachments', id);
export const maxSize = () => Math.floor(getConfig().max_attachment_mb * 1024 * 1024);

export function declareAttachments(
	actor: Actor,
	noteId: number,
	commentId: string | null,
	files: Declaration[]
) {
	for (const file of files) {
		if (file.size > maxSize()) {
			error(413, `${file.name} exceeds the ${getConfig().max_attachment_mb} MB limit`);
		}
		run(
			`insert into attachment (id, note_id, comment_id, storage_key, shared, name, type, size, created_by, created_at)
			 values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			file.id,
			noteId,
			commentId,
			newId(),
			Number(file.shared),
			file.name,
			file.type,
			file.size,
			actor.user.id,
			Date.now()
		);
	}
}

export interface AttachmentRow {
	id: string;
	noteId: number;
	commentId: string | null;
	projectId: string;
	storageKey: string;
	shared: number;
	isText: number;
	name: string;
	type: string;
	size: number;
	creatorId: string;
	uploadedAt: number | null;
}

const select = `
	select a.id, a.note_id noteId, a.comment_id commentId, n.project_id projectId, a.storage_key storageKey,
		a.shared, a.is_text isText, a.name,
		a.type, a.size, a.created_by creatorId, a.uploaded_at uploadedAt
	from attachment a join note n on n.id = a.note_id`;

const toAttachment = (row: AttachmentRow, actor: Actor): Attachment => ({
	id: row.id,
	commentId: row.commentId,
	shared: Boolean(row.shared),
	isText: Boolean(row.isText),
	name: row.name,
	type: row.type,
	size: row.size,
	uploaded: row.uploadedAt !== null,
	url: `/api/v1/attachments/${row.id}`,
	mine: row.creatorId === actor.user.id
});

export function listAttachments(actor: Actor, noteId: number): Attachment[] {
	return all<AttachmentRow>(
		`${select} where a.note_id = ? and (a.shared or a.created_by = ?)
		order by a.rowid`,
		noteId,
		actor.user.id
	).map((row) => toAttachment(row, actor));
}

export function findAttachment(actor: Actor, id: string): AttachmentRow {
	const row = get<AttachmentRow>(`${select} where a.id = ?`, id);
	if (!row || !canSeeProject(actor, row.projectId) || (!row.shared && row.creatorId !== actor.user.id)) {
		error(404, 'Attachment not found');
	}
	return row;
}

function owned(actor: Actor, id: string) {
	const row = findAttachment(actor, id);
	if (row.creatorId !== actor.user.id) error(403, 'This attachment belongs to somebody else');
	return row;
}

export function shareAttachment(actor: Actor, id: string, shared: boolean) {
	owned(actor, id);
	run('update attachment set shared = ? where id = ?', Number(shared), id);
}

/** Validate the whole stream, including UTF-8 sequences split across chunks. */
class TextDetector {
	private decoder = new TextDecoder('utf-8', { fatal: true });
	isText = true;

	check(bytes?: Buffer) {
		if (!this.isText) return;
		try {
			const value = this.decoder.decode(bytes, { stream: !!bytes });
			this.isText = !/[\x00-\x08\x0e-\x1a\x1c-\x1f\x7f]/.test(value);
		} catch {
			this.isText = false;
		}
	}
}

export async function upload(actor: Actor, id: string, body: ReadableStream | null, edit = false) {
	const row = owned(actor, id);
	if (edit && !row.isText) error(400, 'Only uploaded text files can be edited');
	if (!edit && row.uploadedAt) return; // A retry after the response was lost.

	const detector = new TextDetector();
	const temporary = `${filePath(row.storageKey)}.${newId()}.part`;
	const limit = maxSize();
	let size = 0;
	const meter = new Transform({
		transform(chunk: Buffer, _, done) {
			size += chunk.length;
			detector.check(chunk);
			done(size > limit ? new Error('too large') : null, chunk);
		}
	});
	try {
		await pipeline(
			body ? Readable.fromWeb(body as never) : Readable.from([]),
			meter,
			createWriteStream(temporary)
		);
		if (!edit && size !== row.size) error(400, `Expected ${row.size} bytes but received ${size}`);
		detector.check();
		if (edit && !detector.isText) error(400, 'Expected UTF-8 text');
		// Recheck after streaming. A delete, retry or new declaration can race the upload.
		const current = owned(actor, id);
		if (current.storageKey !== row.storageKey) error(409, 'Attachment changed');
		if (!edit && current.uploadedAt) return;
		renameSync(temporary, filePath(row.storageKey));
		run(
			'update attachment set uploaded_at = ?, size = ?, is_text = ? where id = ?',
			Date.now(),
			size,
			Number(detector.isText),
			id
		);
	} catch (cause) {
		if (size > limit) {
			error(413, `Attachments can be at most ${getConfig().max_attachment_mb} MB`);
		}
		throw cause;
	} finally {
		await rm(temporary, { force: true });
	}
}

export async function deleteFiles(ids: string[]) {
	await Promise.all(ids.map((id) => rm(filePath(id), { force: true })));
}

export async function deleteAttachment(actor: Actor, id: string) {
	const row = findAttachment(actor, id);
	if (row.creatorId !== actor.user.id) error(403, 'You can only delete attachments you added');
	run('delete from attachment where id = ?', id);
	await deleteFiles([row.storageKey]);
}

export async function readAttachment(row: AttachmentRow, offset = 0, length = row.size) {
	const file = await open(filePath(row.storageKey), 'r');
	try {
		const buffer = Buffer.alloc(Math.min(length, Math.max(0, row.size - offset)));
		const { bytesRead } = await file.read(buffer, 0, buffer.length, offset);
		return buffer.subarray(0, bytesRead);
	} finally {
		await file.close();
	}
}

/** Types that are safe to show in the browser. Anything else (HTML, SVG, ...) is downloaded. */
const inline = /^(image\/(png|jpeg|gif|webp|avif|heic)|video\/[\w.+-]+|audio\/[\w.+-]+)$/;
export function serve(row: AttachmentRow, request: Request): Response {
	if (!row.uploadedAt) error(404, 'This attachment has not finished uploading');
	const type = row.isText ? 'text/plain; charset=utf-8'
		: inline.test(row.type) ? row.type : 'application/octet-stream';
	const disposition = type === 'application/octet-stream' ? 'attachment' : 'inline';
	const headers = new Headers({
		'content-type': type,
		'content-disposition': `${disposition}; filename*=UTF-8''${encodeURIComponent(row.name)}`,
		'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
		'x-content-type-options': 'nosniff',
		'cache-control': 'private, no-store',
		'accept-ranges': 'bytes'
	});

	// Safari will not play a video from a server without range support.
	const range = request.headers.get('range')?.match(/^bytes=(\d*)-(\d*)$/);
	let start = 0;
	let end = row.size - 1;
	let status = 200;
	if (range && (range[1] || range[2])) {
		if (range[1]) {
			start = Number(range[1]);
			if (range[2]) end = Math.min(end, Number(range[2]));
		} else {
			start = Math.max(0, row.size - Number(range[2]));
		}
		if (start > end) {
			return new Response(null, { status: 416, headers: { 'content-range': `bytes */${row.size}` } });
		}
		status = 206;
		headers.set('content-range', `bytes ${start}-${end}/${row.size}`);
	}
	headers.set('content-length', String(Math.max(0, end - start + 1)));
	if (request.method === 'HEAD' || row.size === 0) return new Response(null, { status, headers });
	const stream = Readable.toWeb(createReadStream(filePath(row.storageKey), { start, end }));
	return new Response(stream as ReadableStream, { status, headers });
}
