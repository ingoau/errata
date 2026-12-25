/** Turns console arguments into a string right away, so no live object is ever held on to. */

const MAX_MESSAGE = 4000;
const MAX_KEYS = 30;
const MAX_DEPTH = 3;

export function formatArguments(args: unknown[]): string {
	let rest = args;
	let start = '';
	if (typeof args[0] === 'string' && args.length > 1 && /%[sdifoOc]/.test(args[0])) {
		let next = 1;
		start = args[0].replace(/%([sdifoOc%])/g, (match, type: string) => {
			if (type === '%') return '%';
			if (next >= args.length) return match;
			const value = args[next++];
			if (type === 'c') return '';
			if (type === 'd' || type === 'i') return String(Math.trunc(Number(value)));
			if (type === 'f') return String(Number(value));
			return format(value);
		});
		rest = args.slice(next);
	}
	const message = [...(start ? [start] : []), ...rest.map((value) => format(value))].join(' ');
	return message.length > MAX_MESSAGE ? `${message.slice(0, MAX_MESSAGE)}…` : message;
}

export function format(value: unknown, depth = 0, seen: object[] = []): string {
	try {
		return inspect(value, depth, seen);
	} catch {
		return '[unreadable]';
	}
}

function inspect(value: unknown, depth: number, seen: object[]): string {
	if (typeof value === 'string') {
		if (depth === 0) return value.slice(0, MAX_MESSAGE);
		return JSON.stringify(value.length > 500 ? `${value.slice(0, 500)}…` : value);
	}
	if (typeof value === 'function') return `[function ${value.name || 'anonymous'}]`;
	if (typeof value === 'bigint') return `${value}n`;
	if (typeof value !== 'object' || value === null) return String(value);

	if (value instanceof Error) {
		// Firefox and Safari leave the message out of the stack.
		const title = `${value.name}: ${value.message}`;
		const stack = value.stack ?? '';
		const text = stack.includes(value.message) ? stack : `${title}\n${stack}`;
		return value.cause === undefined || depth >= MAX_DEPTH
			? text
			: `${text}\nCaused by: ${format(value.cause, depth + 1, seen)}`;
	}
	if (value instanceof Date) return Number.isNaN(+value) ? 'Invalid Date' : value.toISOString();
	if (value instanceof RegExp) return String(value);
	if (typeof Element !== 'undefined' && value instanceof Element) {
		const id = value.id && `#${value.id}`;
		return `<${value.localName}${id}>`;
	}
	if (seen.includes(value)) return '[circular]';

	const name = value.constructor?.name ?? '';
	if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
		return `${name}(${value.byteLength} bytes)`;
	}
	if (depth >= MAX_DEPTH) return Array.isArray(value) ? `[${value.length} items]` : `{${name}}`;

	const inner = [...seen, value];
	const item = (child: unknown) => format(child, depth + 1, inner);
	const list = (items: string[], total: number) =>
		(total > items.length ? [...items, `… ${total - items.length} more`] : items).join(', ');

	if (Array.isArray(value)) {
		return `[${list(value.slice(0, MAX_KEYS).map(item), value.length)}]`;
	}
	if (value instanceof Map) {
		const entries = [...value].slice(0, MAX_KEYS).map(([k, v]) => `${item(k)} => ${item(v)}`);
		return `Map {${list(entries, value.size)}}`;
	}
	if (value instanceof Set) {
		return `Set {${list([...value].slice(0, MAX_KEYS).map(item), value.size)}}`;
	}
	const keys = Object.keys(value);
	const fields = keys
		.slice(0, MAX_KEYS)
		.map((key) => `${key}: ${item((value as Record<string, unknown>)[key])}`);
	const prefix = name && name !== 'Object' ? `${name} ` : '';
	return `${prefix}{${list(fields, keys.length)}}`;
}
