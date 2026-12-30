import { resumeSending } from './send.ts';
import * as store from './store.ts';
import type { AppInfo, OpenOptions } from './types.ts';

export type { AppInfo, OpenOptions };

let app: AppInfo = {};
let opening = false;

/** Tells Errata about your app. Call it once, whenever the app starts. */
export function configure(info: AppInfo) {
	app = info;
}

/** Whether Errata is switched on in this browser. It is off until setEnabled(true). */
export const isEnabled = () => store.isEnabled();

/** Switches Errata on or off in this browser. */
export function setEnabled(enabled: boolean) {
	store.saveEnabled(enabled);
	if (enabled) start();
}

/** Whether this browser has been connected to an Errata project. */
export const isConnected = () => store.readConnection() !== null;

/** Forgets the connection, so that the next open() asks for a code again. */
export const disconnect = () => store.saveConnection(null, null);

/** Opens the note form while Errata is enabled. */
export async function open(options: OpenOptions = {}): Promise<void> {
	if (!store.isEnabled() || opening) return;
	opening = true;
	try {
		start();
		const capture = {
			app,
			createdAt: Date.now(),
			screen: options.screen ?? location.href,
			attachments: [...(options.attachments ?? [])]
		};
		const { showDialog } = await import('./dialog.ts');
		await showDialog(capture);
	} finally {
		opening = false;
	}
}

let resumed = false;

function start() {
	if (!resumed) {
		resumed = true;
		void resumeSending();
		// Fetches the form ahead of time, so that it also opens once the network or the app's own
		// server is gone.
		setTimeout(() => void import('./dialog.ts').catch(() => {}), 1000);
	}
}

if (store.isEnabled()) start();
