export type Level = 'debug' | 'info' | 'warn' | 'error';

/** A log line from your app's own logger. */
export interface LogEntry {
	/** Unix time in milliseconds, such as Date.now(). */
	time: number;
	/** "debug", "info", "warn" or "error". Other common names, such as "fatal", also work. */
	level: string;
	message: string;
}

export interface AppInfo {
	/** Your app's version, such as "1.4.2". */
	version?: string;
	/** The git commit the app was built from. */
	commit?: string;
}

export interface OpenOptions {
	/** Anything that helps explain the app's current state. It must survive JSON.stringify. */
	data?: unknown;
	/** Lines from your app's own logger. Console output is captured without this. */
	logs?: LogEntry[];
	/** The current screen. Defaults to the page's URL. */
	screen?: string;
}

/** What the server is sent. Mirrors `newNote` in server/src/lib/server/notes.ts. */
export interface NotePayload {
	id: string;
	kind: string;
	body: string;
	createdAt: number;
	context: {
		appVersion?: string;
		commit?: string;
		screen?: string;
		device: Record<string, string>;
	};
	data?: unknown;
	logs: { time: number; level: string; message: string; source: 'sdk' | 'app' }[];
	attachments: {
		id: string;
		kind: 'screenshot' | 'file';
		name: string;
		type: string;
		size: number;
	}[];
}

/** A note waiting on this device until the server has all of it. */
export interface QueuedNote {
	id: string;
	note: Omit<NotePayload, 'id' | 'attachments'>;
	files: QueuedFile[];
	/** How far sending has come, and with which connection. */
	progress?: { token: string; noteId: string; created: boolean };
}

export interface QueuedFile {
	kind: 'screenshot' | 'file';
	name: string;
	blob: Blob;
	/** Its attachment id, once sending has started. */
	id?: string;
	sent?: boolean;
}

export interface Connection {
	server: string;
	token: string;
}

export interface Target {
	project: string;
	device: string;
	maxAttachmentBytes: number;
}
