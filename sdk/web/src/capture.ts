import { format, formatArguments } from './format.ts';
import type { Level, NotePayload } from './types.ts';

type Line = NotePayload['logs'][number];

const MAX_LINES = 1000;
const methods = {
	debug: 'debug',
	log: 'info',
	info: 'info',
	warn: 'warn',
	error: 'error',
	trace: 'debug'
} as const satisfies Record<string, Level>;
type Method = keyof typeof methods;

/** A ring buffer: once full, each new line overwrites the oldest one. */
let lines: Line[] = [];
let next = 0;

let capturing = false;
let writing = false;
const originals = new Map<Method, { original: Console[Method]; wrapper: Console[Method] }>();

function record(level: Level, message: string) {
	lines[next] = { time: Date.now(), level, message, source: 'sdk' };
	next = (next + 1) % MAX_LINES;
}

export const capturedLines = (): Line[] => [...lines.slice(next), ...lines.slice(0, next)];

export function startCapture() {
	if (capturing || typeof window === 'undefined') return;
	capturing = true;
	for (const method of Object.keys(methods) as Method[]) {
		const original = console[method];
		const wrapper = (...args: unknown[]) => {
			// Formatting an object can run its getters, which may log something themselves.
			if (capturing && !writing) {
				writing = true;
				record(methods[method], formatArguments(args));
				writing = false;
			}
			original.apply(console, args);
		};
		originals.set(method, { original, wrapper });
		console[method] = wrapper;
	}
	window.addEventListener('error', onError, true);
	window.addEventListener('unhandledrejection', onRejection);
}

export function stopCapture() {
	if (!capturing) return;
	capturing = false;
	for (const [method, { original, wrapper }] of originals) {
		// If something else wrapped the console after us, leave its wrapper in place. Ours is
		// still inside it but only passes the call along.
		if (console[method] === wrapper) console[method] = original;
	}
	originals.clear();
	window.removeEventListener('error', onError, true);
	window.removeEventListener('unhandledrejection', onRejection);
	lines = [];
	next = 0;
}

function onError(event: ErrorEvent | Event) {
	if (event instanceof ErrorEvent) {
		const where = event.filename ? ` (${event.filename}:${event.lineno}:${event.colno})` : '';
		record('error', `Uncaught ${event.error ? format(event.error) : event.message + where}`);
	} else if (event.target instanceof Element) {
		const source = event.target.getAttribute('src') ?? event.target.getAttribute('href');
		record('error', `Failed to load <${event.target.localName}> ${source ?? ''}`);
	}
}

function onRejection(event: PromiseRejectionEvent) {
	record('error', `Unhandled rejection: ${format(event.reason)}`);
}
