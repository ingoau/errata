import assert from 'node:assert/strict';
import { test } from 'node:test';
import { format, formatArguments } from '../src/format.ts';

test('substitutes like the console does', () => {
	assert.equal(formatArguments(['%s is %d°C%c!', 'tea', 80.5, 'color: red', 'extra']), 'tea is 80°C! extra');
	assert.equal(formatArguments(['100%', 5]), '100% 5');
	assert.equal(formatArguments(['50%% of %s']), '50%% of %s');
});

test('describes objects without holding on to them', () => {
	const loop: Record<string, unknown> = { name: 'a' };
	loop.self = loop;
	assert.equal(format(loop), '{name: "a", self: [circular]}');
	assert.equal(format(new Map([['a', [1, 2]]])), 'Map {"a" => [1, 2]}');
	assert.equal(format({ a: { b: { c: { d: 1 } } } }), '{a: {b: {c: {Object}}}}');
	assert.match(format(new Error('outer', { cause: new Error('inner') })), /outer[^]*Caused by: Error: inner/);
});

test('copies are capped', () => {
	assert.ok(formatArguments(['x'.repeat(100_000)]).length < 5000);
	assert.match(format(Array.from({ length: 500 }, (_, i) => i)), /… 470 more\]$/);
});

test('a throwing getter does not reach the app', () => {
	const trap = { get boom() { throw new Error('no'); } };
	assert.equal(format(trap), '[unreadable]');
});
