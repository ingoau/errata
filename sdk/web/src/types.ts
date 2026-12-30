export interface AppInfo {
	/** Your app's version, such as "1.4.2". */
	version?: string;
	/** The git commit the app was built from. */
	commit?: string;
}

export interface OpenOptions {
	/** Files to offer in the form. The sender can remove or share each one. */
	attachments?: File[];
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
	attachments: {
		id: string;
		shared: boolean;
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
	target: Destination & { project: string };
	progress?: { noteId: string; created: boolean };
}

export interface QueuedFile {
	shared: boolean;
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

export interface Destination {
	server: string;
	projectId: string;
	userId: string;
}

export interface Target extends Destination {
	project: string;
	device: string;
	maxAttachmentBytes: number;
}
