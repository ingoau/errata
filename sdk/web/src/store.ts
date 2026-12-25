import type { Connection, QueuedNote, Target } from './types.ts';

/** Small settings live in localStorage, notes that still have to be sent in IndexedDB. */

const keys = {
	enabled: 'errata.enabled',
	connection: 'errata.connection',
	target: 'errata.target',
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

export const readConnection = () => parseCode(read(keys.connection) ?? '');

export function saveConnection(connection: Connection | null, target: Target | null) {
	write(keys.connection, connection && `${connection.server}/connect#${connection.token}`);
	write(keys.target, target && JSON.stringify(target));
}

export function readTarget(): Target | null {
	try {
		return JSON.parse(read(keys.target) ?? 'null');
	} catch {
		return null;
	}
}

let database: Promise<IDBDatabase> | undefined;

function openDatabase(): Promise<IDBDatabase> {
	return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
		const request = indexedDB.open('errata', 1);
		request.onupgradeneeded = () => request.result.createObjectStore('notes', { keyPath: 'id' });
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
