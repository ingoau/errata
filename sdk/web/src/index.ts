import { capturedLines, startCapture, stopCapture } from './capture.ts';
import { loadPainter, requestScreen, takeScreenshot } from './screenshot.ts';
import { resumeSending } from './send.ts';
import * as store from './store.ts';
import type { AppInfo, LogEntry, OpenOptions } from './types.ts';

export type { AppInfo, LogEntry, OpenOptions };

let app: AppInfo = {};
let running = false;
let opening = false;

/** Tells Errata about your app. Call it once, whenever the app starts. */
export function configure(info: AppInfo) {
	app = info;
}

/** Whether Errata is switched on in this browser. It is off until setEnabled(true). */
export const isEnabled = () => store.isEnabled();

/**
 * Switches Errata on or off in this browser. The choice is remembered, and logs are captured
 * from this moment on, without a reload.
 */
export function setEnabled(enabled: boolean) {
	store.saveEnabled(enabled);
	if (enabled) start();
	else {
		stopCapture();
		running = false;
	}
}

/** Whether this browser has been connected to an Errata project. */
export const isConnected = () => store.readConnection() !== null;

/** Forgets the connection, so that the next open() asks for a code again. */
export const disconnect = () => store.saveConnection(null, null);

/**
 * Takes a screenshot and opens the note form. Does nothing while Errata is switched off, so it
 * is fine to leave your trigger in place all the time.
 *
 * Call it directly from a click or key handler, without awaiting anything first: browsers only
 * allow a screenshot right after the person did something.
 */
export async function open(options: OpenOptions = {}): Promise<void> {
	if (!store.isEnabled() || opening) return;
	opening = true;
	try {
		const screen = requestScreen();
		start();
		const logs = [
			...(options.logs ?? []).map(({ time, level, message }) => ({
				time: Number(time) || Date.now(),
				level: String(level),
				message: String(message),
				source: 'app' as const
			})),
			...capturedLines()
		];
		const createdAt = Date.now();
		const data = snapshot(options.data);
		const [{ showDialog }, screenshot] = await Promise.all([
			import('./dialog.ts'),
			takeScreenshot(screen)
		]);
		await showDialog({
			app,
			logs,
			createdAt,
			data,
			screen: options.screen ?? location.href,
			screenshot
		});
	} finally {
		opening = false;
	}
}

/** Copies the app's data as it is now, so that nothing can change or fail later. */
function snapshot(data: unknown): unknown {
	try {
		return JSON.parse(JSON.stringify(data) ?? 'null');
	} catch (error) {
		return `This app's data could not be turned into JSON: ${error}`;
	}
}

let resumed = false;

function start() {
	if (running) return;
	running = true;
	startCapture();
	if (!resumed) {
		resumed = true;
		void resumeSending();
		// Fetches the form ahead of time, so that it also opens once the network or the app's own
		// server is gone.
		setTimeout(() => void Promise.allSettled([import('./dialog.ts'), loadPainter()]), 1000);
	}
}

if (store.isEnabled()) start();
