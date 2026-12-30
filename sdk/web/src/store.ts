import type { Connection, QueuedNote, Target } from './types.ts';

/** Small settings live in localStorage, notes that still have to be sent in IndexedDB. */

const keys = {
	enabled: 'errata.enabled',
	connection: 'errata.connection',
	draft: 'errata.draft'
};

function read(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null; // No storage on the server, or it is blocked.
	}
}

function write(key: string, value: string | null) {
	try {
		if (value === null) localStorage.removeItem(key);
		else localStorage.setItem(key, value);
	} catch {
		// Blocked or full. The setting then lasts until the page is closed.
	}
}

export const isEnabled = () => read(keys.enabled) === '1';
export const saveEnabled = (enabled: boolean) => write(keys.enabled, enabled ? '1' : null);

export const readDraft = () => read(keys.draft) ?? '';
export const saveDraft = (text: string) => write(keys.draft, text || null);

/** A connection code is a URL: https://errata.example.com/connect#ed_token */
export function parseCode(code: string): Connection | null {
	try {
		const url = new URL(code.trim());
		const token = url.hash.slice(1);
		return /^https?:$/.test(url.protocol) && token.startsWith('ed_')
			? { server: url.origin, token }
			: null;
	} catch {
		return null;
	}
}

function savedConnection(): { connection: Connection; target: Target } | null {
	try {
		const value = JSON.parse(read(keys.connection) ?? 'null');
		if (!value?.target?.userId || !value.target.projectId ||
			value.target.server !== value.connection.server || !value.connection.token) return null;
		return value;
	} catch {
		return null;
	}
}

export const readConnection = () => savedConnection()?.connection ?? null;
export const readTarget = () => savedConnection()?.target ?? null;

export function saveConnection(connection: Connection | null, target: Target | null) {
	write(keys.connection, connection && target && JSON.stringify({ connection, target }));
}

let database: Promise<IDBDatabase> | undefined;

function openDatabase(): Promise<IDBDatabase> {
	return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
		const request = indexedDB.open('errata', 2);
		request.onupgradeneeded = () => {
			const db = request.result;
			if (db.objectStoreNames.contains('notes')) db.deleteObjectStore('notes');
			db.createObjectStore('notes', { keyPath: 'id' });
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	}).catch((error) => {
		database = undefined;
		throw error;
	}));
}

async function store<T>(
	mode: IDBTransactionMode,
	action: (notes: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
	const transaction = (await openDatabase()).transaction('notes', mode);
	const request = action(transaction.objectStore('notes'));
	return new Promise((resolve, reject) => {
		// Waiting for the whole transaction means the note is really on disk.
		transaction.oncomplete = () => resolve(request.result);
		transaction.onerror = transaction.onabort = () => reject(transaction.error ?? request.error);
	});
}

export const putNote = (note: QueuedNote) => store('readwrite', (notes) => notes.put(note));
export const deleteNote = (id: string) => store('readwrite', (notes) => notes.delete(id));
export const hasNote = async (id: string) => (await store('readonly', (notes) => notes.count(id))) > 0;
export const queuedNotes = (): Promise<QueuedNote[]> => store('readonly', (notes) => notes.getAll());
export const countNotes = () => store('readonly', (notes) => notes.count());
