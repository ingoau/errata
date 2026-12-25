import Dialog from './Dialog.svelte';
import type { AppInfo, NotePayload } from './types.ts';

/** Everything collected before the form opened. */
export interface Capture {
	app: AppInfo;
	logs: NotePayload['logs'];
	createdAt: number;
	data: unknown;
	screen: string;
	screenshot: Blob | null;
}

const TAG = 'errata-dialog';

/** Resolves once the form is closed. */
export function showDialog(capture: Capture): Promise<void> {
	if (!customElements.get(TAG)) customElements.define(TAG, Dialog.element!);
	return new Promise((resolve) => {
		const element = document.createElement(TAG);
		Object.assign(element, {
			capture,
			onclosed: () => {
				element.remove();
				resolve();
			}
		});
		// Keeps the app's own shortcuts from reacting to what is typed into the form.
		for (const type of ['keydown', 'keyup', 'keypress', 'paste', 'copy', 'cut']) {
			element.addEventListener(type, (event) => event.stopPropagation());
		}
		document.body.append(element);
	});
}

export function deviceInfo(): Record<string, string> {
	return {
		Browser: navigator.userAgent,
		Viewport: `${innerWidth} × ${innerHeight} at ${+devicePixelRatio.toFixed(2)}x`,
		Language: navigator.language,
		'Time zone': Intl.DateTimeFormat().resolvedOptions().timeZone
	};
}
