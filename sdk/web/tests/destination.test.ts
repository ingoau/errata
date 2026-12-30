import assert from 'node:assert/strict';
import test from 'node:test';
import { sameDestination } from '../src/send.ts';

test('pending notes require the original server, project and uploader', () => {
	const saved = { server: 'https://errata.example', projectId: 'p', userId: 'u' };
	assert.ok(sameDestination(saved, { ...saved }));
	for (const key of Object.keys(saved)) {
		assert.equal(sameDestination(saved, { ...saved, [key]: 'other' }), false);
	}
});
