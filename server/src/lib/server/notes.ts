import { error } from '@sveltejs/kit';
import { z } from 'zod';
import {
	kinds,
	levels,
	statuses,
	titleOf,
	type Comment,
	type Kind,
	type LogLine,
	type Note,
	type NoteContext,
	type NoteSummary,
	type Status,
	type StatusChange
} from '#lib/objects.ts';
import { byline, canSeeProject, isAdmin, type Actor } from './actor.ts';
import {
	declaration,
	declareAttachments,
	deleteFiles,
	listAttachments,
	type Declaration
} from './attachments.ts';
import { all, get, run, transaction } from './db.ts';

/** Accepts the names that common loggers use and folds them into the four levels we show. */
const level = z.preprocess((value) => {
	const name = String(value).toLowerCase();
	if (name === 'verbose' || name === 'trace') return 'debug';
	if (name === 'log' || name === 'notice') return 'info';
	if (name === 'warning') return 'warn';
	if (name === 'fatal' || name === 'critical' || name === 'assert') return 'error';
	return name;
}, z.enum(levels).catch('info'));

/** Text from an app, cut to size. Refusing it would leave the note stuck on somebody's device. */
const cut = (max: number) => z.string().transform((text) => text.slice(0, max));

const logLine = z.object({
	time: z.number(),
	level,
	message: cut(20_000),
	source: z.enum(['sdk', 'app']).default('app')
});

export const newNote = z.object({
	/** Made by the client, so that sending the same note twice only creates it once. */
	id: z.uuid().transform((id) => id.toLowerCase()),
	/** Needed with a user token. A device token already belongs to one project. */
	projectId: z.string().optional(),
	kind: z.enum(kinds).default('bug'),
	body: z.string().trim().min(1).max(100_000),
	createdAt: z.number().optional(),
	context: z
		.object({
			appVersion: cut(500).optional(),
			commit: cut(500).optional(),
			screen: cut(4000).optional(),
			device: z.record(z.string().max(200), cut(4000)).optional()
		})
		.default({}),
	data: z.json().optional(),
	logs: z
		.array(logLine)
		.transform((lines) => lines.slice(-20_000))
		.default([]),
	attachments: z.array(declaration).default([])
});

export const newComment = z.object({
	id: z.uuid().transform((id) => id.toLowerCase()),
	body: z.string().trim().max(100_000).default(''),
	attachments: z.array(declaration).default([])
});

export const noteFilter = z.object({
	project: z.string().optional(),
	/** A status, or "active" for everything that is not done. */
	status: z.enum([...statuses, 'active']).optional(),
	kind: z.enum(kinds).optional(),
	device: z.string().optional(),
	/** Text to look for in notes and their comments. */
	search: z.string().trim().optional(),
	/** Only notes with a lower number, for paging. */
	before: z.coerce.number().optional(),
	limit: z.coerce.number().int().min(1).max(200).default(50)
});
export type NoteFilter = z.input<typeof noteFilter>;

export function createNote(actor: Actor, input: z.output<typeof newNote>): number {
	const projectId = actor.device ? actor.projects![0] : input.projectId;
	if (!projectId) error(400, 'projectId is required');
	if (!canSeeProject(actor, projectId) || !get('select 1 from project where id = ?', projectId)) {
		error(404, 'No such project');
	}
	const existing = get<{ id: number; created_by: string }>(
		'select id, created_by from note where uid = ?',
		input.id
	);
	if (existing) {
		if (existing.created_by !== actor.user.id) error(409, 'That note id is already taken');
		return existing.id;
	}
	const now = Date.now();
	const logs = input.logs.sort((a, b) => a.time - b.time);
	return transaction(() => {
		const { id } = get<{ id: number }>(
			`insert into note (uid, project_id, device_id, kind, body, created_by, via, created_at,
				received_at, context, data, logs)
			 values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) returning id`,
			input.id,
			projectId,
			actor.device?.id ?? null,
			input.kind,
			input.body,
			actor.user.id,
			actor.via,
			// A note written offline keeps the time it was written, unless that clock is ahead.
			Math.min(input.createdAt ?? now, now),
			now,
			JSON.stringify(input.context),
			input.data == null ? null : JSON.stringify(input.data),
			JSON.stringify(logs)
		)!;
		declareAttachments(actor, id, null, input.attachments);
		return id;
	});
}

interface SummaryRow {
	id: number;
	projectId: string;
	projectName: string;
	kind: Kind;
	status: Status;
	body: string;
	device: string | null;
	author: string;
	via: string | null;
	createdAt: number;
	comments: number;
	attachments: number;
	screenshotId: string | null;
}

const summaryColumns = `
	n.id, n.project_id projectId, p.name projectName, n.kind, n.status, n.body, d.name device,
	u.name author, n.via, n.created_at createdAt,
	(select count(*) from comment c where c.note_id = n.id) comments,
	(select count(*) from attachment a where a.note_id = n.id and a.kind != 'screenshot') attachments,
	(select a.id from attachment a where a.note_id = n.id and a.kind = 'screenshot'
		and a.uploaded_at is not null limit 1) screenshotId`;

const noteTables = `
	from note n
	join project p on p.id = n.project_id
	join user u on u.id = n.created_by
	left join device d on d.id = n.device_id`;

const toSummary = ({ body, via, screenshotId, ...row }: SummaryRow): NoteSummary => ({
	...row,
	title: titleOf(body),
	author: byline(row.author, via),
	screenshot: screenshotId && `/api/v1/attachments/${screenshotId}`
});

function conditions(actor: Actor, filter: z.output<typeof noteFilter>) {
	const where: string[] = ['1'];
	const params: (string | number)[] = [];
	const add = (sql: string, ...values: (string | number)[]) => {
		where.push(sql);
		params.push(...values);
	};
	if (actor.projects) {
		add(`n.project_id in (${actor.projects.map(() => '?').join()})`, ...actor.projects);
	}
	if (filter.project) add('n.project_id = ?', filter.project);
	if (filter.kind) add('n.kind = ?', filter.kind);
	if (filter.device) add('n.device_id = ?', filter.device);
	if (filter.search) {
		const like = `%${filter.search.replace(/[\\%_]/g, '\\$&')}%`;
		add(
			`(n.body like ? escape '\\' or n.id = ? or exists (
				select 1 from comment c where c.note_id = n.id and c.body like ? escape '\\'))`,
			like,
			Number(filter.search.replace('#', '')) || -1,
			like
		);
	}
	return { where, params, add };
}

export function listNotes(actor: Actor, filter: z.output<typeof noteFilter>): NoteSummary[] {
	const { where, params, add } = conditions(actor, filter);
	if (filter.status === 'active') add(`n.status != 'done'`);
	else if (filter.status) add('n.status = ?', filter.status);
	if (filter.before) add('n.id < ?', filter.before);
	return all<SummaryRow>(
		`select ${summaryColumns} ${noteTables} where ${where.join(' and ')}
		 order by n.id desc limit ?`,
		...params,
		filter.limit
	).map(toSummary);
}

/** How many notes match in each status, ignoring the filter's own status. */
export function countNotes(actor: Actor, filter: z.output<typeof noteFilter>) {
	const { where, params } = conditions(actor, filter);
	const counts: Record<Status, number> = { open: 0, in_progress: 0, done: 0 };
	for (const row of all<{ status: Status; count: number }>(
		`select n.status, count(*) count from note n where ${where.join(' and ')} group by n.status`,
		...params
	)) {
		counts[row.status] = row.count;
	}
	return counts;
}

type NoteRow = SummaryRow & {
	creatorId: string;
	receivedAt: number;
	context: string;
	data: string | null;
	logs: string;
};

function findNote(actor: Actor, id: number): { projectId: string; creatorId: string; status: Status } {
	const row = get<{ projectId: string; creatorId: string; status: Status }>(
		'select project_id projectId, created_by creatorId, status from note where id = ?',
		id
	);
	if (!row || !canSeeProject(actor, row.projectId)) error(404, `There is no note #${id}`);
	return row;
}

export function getNote(actor: Actor, id: number): Note {
	findNote(actor, id);
	const row = get<NoteRow>(
		`select ${summaryColumns}, n.created_by creatorId, n.received_at receivedAt, n.context, n.data,
			n.logs
		 ${noteTables} where n.id = ?`,
		id
	)!;
	const attachments = listAttachments(actor, id);
	const comments = all<{
		id: string;
		body: string;
		author: string;
		creatorId: string;
		via: string | null;
		createdAt: number;
	}>(
		`select c.id, c.body, u.name author, c.created_by creatorId, c.via, c.created_at createdAt
		 from comment c join user u on u.id = c.created_by where c.note_id = ? order by c.created_at`,
		id
	).map(
		({ creatorId, via, ...comment }): Comment => ({
			...comment,
			author: byline(comment.author, via),
			attachments: attachments.filter((file) => file.commentId === comment.id),
			mine: creatorId === actor.user.id
		})
	);
	const statusChanges = all<{
		from: Status;
		to: Status;
		author: string;
		via: string | null;
		createdAt: number;
	}>(
		`select s.from_status "from", s.to_status "to", u.name author, s.via, s.created_at createdAt
		 from status_change s join user u on u.id = s.created_by where s.note_id = ? order by s.id`,
		id
	).map(
		({ via, ...change }): StatusChange => ({ ...change, author: byline(change.author, via) })
	);
	return {
		id: row.id,
		projectId: row.projectId,
		projectName: row.projectName,
		kind: row.kind,
		status: row.status,
		title: titleOf(row.body),
		body: row.body,
		device: row.device,
		author: byline(row.author, row.via),
		createdAt: row.createdAt,
		receivedAt: row.receivedAt,
		context: JSON.parse(row.context) as NoteContext,
		data: row.data === null ? null : JSON.parse(row.data),
		logs: JSON.parse(row.logs) as LogLine[],
		attachments: attachments.filter((file) => !file.commentId),
		comments,
		statusChanges,
		canDelete: row.creatorId === actor.user.id || isAdmin(actor)
	};
}

export function setStatus(actor: Actor, id: number, status: Status) {
	const note = findNote(actor, id);
	if (note.status === status) return;
	transaction(() => {
		run('update note set status = ? where id = ?', status, id);
		run(
			`insert into status_change (note_id, from_status, to_status, created_by, via, created_at)
			 values (?, ?, ?, ?, ?, ?)`,
			id,
			note.status,
			status,
			actor.user.id,
			actor.via,
			Date.now()
		);
	});
}

export async function deleteNote(actor: Actor, id: number) {
	const note = findNote(actor, id);
	if (note.creatorId !== actor.user.id && !isAdmin(actor)) {
		error(403, 'You can only delete notes you created');
	}
	const files = all<{ id: string }>('select id from attachment where note_id = ?', id);
	run('delete from note where id = ?', id);
	await deleteFiles(files.map((file) => file.id));
}

export function addComment(
	actor: Actor,
	noteId: number,
	input: { id: string; body: string; attachments: Declaration[] }
) {
	findNote(actor, noteId);
	if (!input.body && !input.attachments.length) error(400, 'Write something or attach a file');
	if (get('select 1 from comment where id = ? and created_by = ?', input.id, actor.user.id)) return;
	transaction(() => {
		run(
			`insert into comment (id, note_id, body, created_by, via, created_at)
			 values (?, ?, ?, ?, ?, ?)`,
			input.id,
			noteId,
			input.body,
			actor.user.id,
			actor.via,
			Date.now()
		);
		declareAttachments(actor, noteId, input.id, input.attachments);
	});
}

export async function deleteComment(actor: Actor, id: string) {
	const comment = get<{ creatorId: string; projectId: string }>(
		`select c.created_by creatorId, n.project_id projectId
		 from comment c join note n on n.id = c.note_id where c.id = ?`,
		id
	);
	if (!comment || !canSeeProject(actor, comment.projectId)) error(404, 'No such comment');
	if (comment.creatorId !== actor.user.id) error(403, 'You can only delete your own comments');
	const files = all<{ id: string }>('select id from attachment where comment_id = ?', id);
	run('delete from comment where id = ?', id);
	await deleteFiles(files.map((file) => file.id));
}
