/** The shapes shared by the server, the dashboard and the API. */

export const statuses = ['open', 'in_progress', 'done'] as const;
export type Status = (typeof statuses)[number];
export const statusLabel: Record<Status, string> = {
	open: 'Open',
	in_progress: 'In progress',
	done: 'Done'
};

export const kinds = ['bug', 'idea', 'other'] as const;
export type Kind = (typeof kinds)[number];
export const kindLabel: Record<Kind, string> = { bug: 'Bug', idea: 'Idea', other: 'Other' };

export const levels = ['debug', 'info', 'warn', 'error'] as const;
export type Level = (typeof levels)[number];

export interface Project {
	id: string;
	name: string;
	createdBy: string;
	createdAt: number;
	openNotes: number;
	mine: boolean;
}

export interface Device {
	id: string;
	projectId: string;
	name: string;
	createdBy: string;
	createdAt: number;
	lastSeenAt: number | null;
	mine: boolean;
}

export interface Attachment {
	id: string;
	commentId: string | null;
	kind: 'screenshot' | 'file';
	name: string;
	type: string;
	size: number;
	/** False while the device that sent the note is still uploading this file. */
	uploaded: boolean;
	url: string;
	mine: boolean;
}

export interface NoteSummary {
	id: number;
	projectId: string;
	projectName: string;
	kind: Kind;
	status: Status;
	/** The first line of the body. */
	title: string;
	device: string | null;
	author: string;
	createdAt: number;
	comments: number;
	attachments: number;
	/** URL of the screenshot, for the thumbnail. */
	screenshot: string | null;
}

export interface NoteContext {
	appVersion?: string;
	commit?: string;
	/** Current screen name or URL. */
	screen?: string;
	device?: Record<string, string>;
}

export interface LogLine {
	/** Unix milliseconds. */
	time: number;
	level: Level;
	message: string;
	/** "sdk" for lines the SDK captured, "app" for lines the app passed in. */
	source: 'sdk' | 'app';
}

export interface Comment {
	id: string;
	body: string;
	author: string;
	createdAt: number;
	attachments: Attachment[];
	mine: boolean;
}

export interface StatusChange {
	from: Status;
	to: Status;
	author: string;
	createdAt: number;
}

export interface Note extends Omit<NoteSummary, 'comments' | 'attachments' | 'screenshot'> {
	body: string;
	receivedAt: number;
	context: NoteContext;
	data: unknown;
	logs: LogLine[];
	attachments: Attachment[];
	comments: Comment[];
	statusChanges: StatusChange[];
	canDelete: boolean;
}

export const titleOf = (body: string) => body.trim().split('\n', 1)[0].slice(0, 200);
