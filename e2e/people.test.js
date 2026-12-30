import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
	api,
	call,
	claim,
	joinWith,
	launch,
	newPerson,
	screenshot,
	startErrata
} from './helpers.js';

let errata, browser, owner, mate, project;

before(async () => {
	[errata, browser] = await Promise.all([startErrata('max_attachment_mb = 1'), launch()]);
	owner = (await claim(errata, browser)).page;
	project = (await api(owner, 'POST', 'projects', { name: 'Tea timer' })).body.project;
});

after(async () => {
	await browser?.close();
	await errata?.stop();
});

const newNote = (body, extra = {}) => ({ id: randomUUID(), projectId: project.id, body, ...extra });

test('inviting somebody', async () => {
	await owner.goto(`${errata.url}/people`);
	await owner.getByRole('button', { name: 'Invite someone' }).click();
	const link = await owner.getByLabel('Invite link', { exact: true }).last().textContent();
	await owner.keyboard.press('Escape');

	const person = await newPerson(browser);
	mate = person.page;
	await mate.goto(link);
	await mate.getByLabel('Your name').fill('ingo');
	await mate.getByRole('button', { name: 'Create passkey' }).click();
	await mate.getByText('That name is already taken').waitFor();
	await joinWith(person, link, 'Sam');

	await owner.reload();
	await owner.getByText('Sam').waitFor();
	await screenshot(owner, '30-people');
	assert.equal((await api(mate, 'POST', 'invites')).status, 403);
	await mate.goto(`${errata.url}/people`);
	await mate.getByText('Only the owner can invite or remove people.').waitFor();
	assert.equal(await mate.getByRole('button', { name: 'Invite someone' }).count(), 0);
});

test('who can delete what', async () => {
	const theirs = (await api(owner, 'POST', 'notes', newNote('From the owner'))).body.id;
	const own = (await api(mate, 'POST', 'notes', newNote('From Sam'))).body.id;
	const comment = randomUUID();
	await api(owner, 'POST', `notes/${own}/comments`, { id: comment, body: 'Hm' });

	assert.equal((await api(mate, 'DELETE', `notes/${theirs}`)).status, 403);
	assert.equal((await api(mate, 'DELETE', `comments/${comment}`)).status, 403);
	assert.equal((await api(mate, 'DELETE', `projects/${project.id}`)).status, 403);
	assert.equal((await api(owner, 'DELETE', `comments/${comment}`)).status, 204);
	assert.equal((await api(owner, 'DELETE', `notes/${own}`)).status, 204, 'the owner may');
	assert.equal((await api(mate, 'PATCH', `notes/${theirs}`, { status: 'done' })).status, 204);
	assert.equal((await api(mate, 'POST', 'projects', { name: 'Sam’s app' })).status, 201);
});

test('API tokens stay within their scope', async () => {
	const other = (await api(mate, 'POST', 'projects', { name: 'Other' })).body.project;
	const make = async (options) =>
		(await api(mate, 'POST', 'tokens', { name: 'x', projects: null, canWrite: false, ...options }))
			.body.token;
	const reader = await make({});
	const writer = await make({ canWrite: true, projects: [other.id] });

	assert.equal((await call(errata, reader, 'GET', 'notes')).status, 200);
	assert.equal((await call(errata, reader, 'POST', 'notes', newNote('no'))).status, 403);
	assert.equal((await call(errata, writer, 'POST', 'notes', newNote('no'))).status, 404);
	assert.equal(
		(await call(errata, writer, 'POST', 'notes', newNote('yes', { projectId: other.id }))).status,
		201
	);
	const { notes } = (await call(errata, writer, 'GET', 'notes')).body;
	assert.deepEqual(
		notes.map((note) => note.title),
		['yes']
	);
	assert.deepEqual(
		(await call(errata, writer, 'GET', 'projects')).body.projects.map((project) => project.name),
		['Other']
	);
	for (const [method, path] of [
		['POST', 'tokens'],
		['POST', 'invites'],
		['DELETE', `projects/${other.id}`]
	]) {
		assert.equal((await call(errata, writer, method, path, {})).status, 403, path);
	}
	assert.equal((await call(errata, null, 'GET', 'notes')).status, 401);
	assert.equal((await call(errata, 'eu_wrong', 'GET', 'notes')).status, 401);
	const refusal = async (token) =>
		(await call(errata, token, 'POST', 'notes', newNote('Refused'))).body.message;
	assert.match(await refusal('eu_wrong'), /^Sign in, or send a valid token/);
	assert.equal(await refusal('ed_wrong'), 'This connection code is invalid or revoked');
});

test('device tokens can only submit, and only once per note', async () => {
	const { device, code } = (
		await api(mate, 'POST', `projects/${project.id}/devices`, { name: 'Pixel 8' })
	).body;
	const token = code.split('#')[1];
	assert.equal((await call(errata, token, 'GET', 'me')).body.project, 'Tea timer');
	assert.equal((await call(errata, token, 'GET', 'notes')).status, 403);

	const file = { id: randomUUID(), name: 'clip.mp4', type: 'video/mp4', size: 10 };
	const note = newNote('From a phone', { projectId: undefined, attachments: [file] });
	const first = await call(errata, token, 'POST', 'notes', note);
	const again = await call(errata, token, 'POST', 'notes', note);
	assert.equal(first.body.id, again.body.id);
	assert.equal((await call(errata, token, 'PATCH', `notes/${first.body.id}`, {})).status, 403);

	const put = (body) =>
		fetch(`${errata.url}/api/v1/attachments/${file.id}`, {
			method: 'PUT',
			headers: {
				authorization: `Bearer ${token}`,
				'content-type': 'application/octet-stream',
				origin: 'https://some.app'
			},
			body
		});
	assert.equal((await put('short')).status, 400, 'a cut-off upload is not accepted');
	const pending = (await api(mate, 'GET', `notes/${first.body.id}`)).body.note;
	assert.equal(pending.attachments[0].uploaded, false);
	const uploaded = await put('0123456789');
	assert.equal(uploaded.status, 204);
	assert.equal(uploaded.headers.get('access-control-allow-origin'), '*');
	const part = await mate.evaluate(async (id) => {
		const response = await fetch(`/api/v1/attachments/${id}`, { headers: { range: 'bytes=2-4' } });
		return [response.status, response.headers.get('content-range'), await response.text()];
	}, file.id);
	assert.deepEqual(part, [206, 'bytes 2-4/10', '234']);

	const huge = { id: randomUUID(), name: 'huge.bin', size: 2 * 1024 * 1024 };
	const tooBig = newNote('Too big', { projectId: undefined, attachments: [huge] });
	assert.equal((await call(errata, token, 'POST', 'notes', tooBig)).status, 413);

	assert.equal((await api(owner, 'DELETE', `devices/${device.id}`)).status, 403);
	assert.equal((await api(mate, 'DELETE', `devices/${device.id}`)).status, 204);
	assert.equal((await call(errata, token, 'POST', 'notes', newNote('late'))).status, 401);
});

test('private files stay hidden from other people, including the owner', async () => {
	const bytes = 'a line of text\n'.repeat(40000);
	const file = { id: randomUUID(), name: 'private.bin', size: bytes.length };
	const binary = { id: randomUUID(), name: 'binary.txt', type: 'text/plain', size: 3, shared: true };
	const id = (await api(mate, 'POST', 'notes', newNote('File permissions', {
		attachments: [file, binary]
	}))).body.id;
	const commentFile = { ...file, id: randomUUID(), name: 'comment.bin' };
	await api(mate, 'POST', `notes/${id}/comments`, {
		id: randomUUID(), body: 'File below', attachments: [commentFile]
	});
	const path = `attachments/${file.id}`;
	const raw = (page, id, method, body) => page.evaluate(async ([id, method, body]) => {
		const response = await fetch(`/api/v1/attachments/${id}`, {
			method, body, headers: { 'content-type': 'text/plain' }
		});
		return [response.status, await response.text()];
	}, [id, method, body]);
	assert.equal((await raw(mate, file.id, 'PUT', bytes))[0], 204);
	assert.equal((await raw(mate, binary.id, 'PUT', 'a\0b'))[0], 204);
	const fileOnly = { ...file, id: randomUUID(), name: 'hidden.bin' };
	await api(mate, 'POST', `notes/${id}/comments`, { id: randomUUID(), attachments: [fileOnly] });
	const read = async (who) => (await api(who, 'GET', `notes/${id}`)).body.note;
	const summary = async () => (await api(owner, 'GET', 'notes?search=File%20permissions')).body.notes[0];
	const visible = await read(owner);
	assert.deepEqual(visible.attachments.map((file) => file.id), [binary.id]);
	assert.equal(visible.attachments[0].isText, false);
	assert.deepEqual(visible.comments[0].attachments, []);
	assert.equal(visible.comments.length, 1);
	assert.equal((await summary()).comments, 1);
	assert.equal((await read(mate)).comments.length, 2);
	assert.equal((await summary()).attachments, 1);
	assert.equal((await read(mate)).attachments[0].isText, true);
	assert.equal((await raw(owner, file.id, 'GET'))[0], 404);
	assert.equal((await api(owner, 'PATCH', path, { shared: true })).status, 404);
	assert.equal((await raw(mate, binary.id, 'PATCH', 'text'))[0], 400);
	assert.equal((await api(mate, 'PATCH', path, { shared: true })).status, 204);
	assert.equal((await summary()).attachments, 2);
	assert.deepEqual(await raw(owner, file.id, 'GET'), [200, bytes]);
	assert.equal((await raw(owner, file.id, 'PATCH', 'changed'))[0], 403);
	assert.equal((await api(owner, 'DELETE', path)).status, 403);
	assert.equal((await api(owner, 'PATCH', path, { shared: false })).status, 403);
	await owner.goto(`${errata.url}/notes/${id}`);
	await owner.locator('.cm-line').first().waitFor();
	assert.ok(await owner.locator('.cm-line').count() < 500, 'only the viewport is rendered');
	assert.equal(await owner.getByText('Edit text').count(), 0);
	assert.equal((await api(mate, 'PATCH', path, { shared: false })).status, 204);
	assert.equal((await raw(owner, file.id, 'GET'))[0], 404);
	const version = (await read(mate)).attachments[0].version;
	assert.equal((await raw(mate, file.id, 'PATCH', 'updated ✓'))[0], 204);
	const stale = await mate.evaluate(async ([path, version]) => {
		const response = await fetch(`/api/v1/${path}`, {
			method: 'PATCH', headers: { 'if-match': `"${version}"`, 'content-type': 'application/octet-stream' },
			body: 'stale'
		});
		return response.status;
	}, [path, version]);
	assert.equal(stale, 412);
	assert.equal((await raw(mate, file.id, 'PATCH', 'bad\0bytes'))[0], 400);
	await raw(mate, file.id, 'PUT', bytes); // A delayed retry must not restore the original.
	assert.deepEqual(await raw(mate, file.id, 'GET'), [200, 'updated ✓']);
	assert.equal((await read(mate)).attachments[0].size, Buffer.byteLength('updated ✓'));
	await owner.reload();
	await owner.getByText('binary.txt', { exact: true }).first().waitFor();
	assert.equal(await owner.getByText('private.bin').count(), 0);
});

test('dashboard note and comment forms share only the selected files', async () => {
	await mate.goto(`${errata.url}/notes`);
	await mate.getByRole('searchbox').waitFor();
	await mate.keyboard.press('n');
	const form = mate.getByRole('dialog', { name: 'New note' });
	await form.getByLabel('Note', { exact: true }).fill('Files from the dashboard');
	const attach = async (form, prefix) => {
		await form.locator('input[type=file]').setInputFiles(['private', 'shared'].map((visibility) => ({
			name: `${prefix}-${visibility}.txt`,
			mimeType: 'text/plain',
			buffer: Buffer.from('\uFEFFfirst\r\nsecond\r\n')
		})));
		assert.equal(await form.getByLabel(`Share ${prefix}-private.txt with project`).isChecked(), false);
		await form.getByLabel(`Share ${prefix}-shared.txt with project`).check();
	};
	await attach(form, 'note');
	await form.getByRole('button', { name: 'Create note' }).click();
	await mate.getByRole('heading', { name: 'Files from the dashboard' }).waitFor();
	await attach(mate.locator('article form'), 'comment');
	await mate.getByRole('button', { name: 'Comment', exact: true }).click();
	await mate.getByRole('link', { name: 'comment-private.txt', exact: true }).waitFor();
	const path = new URL(mate.url()).pathname.slice(1);
	const visible = (await api(owner, 'GET', path)).body.note;
	assert.deepEqual(visible.attachments.map((file) => file.name), ['note-shared.txt']);
	assert.deepEqual(visible.comments[0].attachments.map((file) => file.name), ['comment-shared.txt']);

	const row = mate.locator('li').filter({ has: mate.getByRole('link', { name: 'note-shared.txt' }) }).last();
	await row.getByText('Edit text').click();
	await mate.keyboard.press('ControlOrMeta+Home');
	await mate.keyboard.insertText('changed ');
	await row.getByText('Save changes').click();
	await row.getByText('Edit text').waitFor();
	const bytes = await mate.evaluate(async (url) => Array.from(new Uint8Array(
		await (await fetch(url)).arrayBuffer()
	)), visible.attachments[0].url);
	assert.deepEqual(Buffer.from(bytes), Buffer.from('\uFEFFchanged first\r\nsecond\r\n'));
});

test('other sites cannot act with the session cookie', async () => {
	const cookies = await owner.context().cookies(errata.url);
	const cookie = cookies.map(({ name, value }) => `${name}=${value}`).join('; ');
	const request = (origin, method = 'POST') =>
		fetch(`${errata.url}/api/v1/projects`, {
			method,
			headers: { cookie, 'content-type': 'application/json', ...(origin && { origin }) },
			body: method === 'POST' ? '{"name":"Forged"}' : undefined
		});
	assert.equal((await request('https://evil.example')).status, 401);
	assert.equal((await request('null')).status, 401);
	assert.equal((await request(errata.url)).status, 201);
	const form = await fetch(`${errata.url}/api/v1/projects`, {
		method: 'POST',
		headers: { cookie, origin: 'https://evil.example', 'content-type': 'text/plain' },
		body: '{"name":"Forged"}'
	});
	assert.equal(form.status, 403);
});

test('removing somebody ends all of their access at once', async () => {
	const token = (
		await api(mate, 'POST', 'tokens', { name: 'script', projects: null, canWrite: false })
	).body.token;
	const { code } = (await api(mate, 'POST', `projects/${project.id}/devices`, { name: 'Phone' }))
		.body;
	const id = (await api(mate, 'POST', 'notes', newNote('Sam was here'))).body.id;

	await owner.goto(`${errata.url}/people`);
	await owner.getByRole('button', { name: 'Actions for Sam' }).click();
	await owner.getByRole('menuitem', { name: 'Remove' }).click();
	await owner.getByRole('button', { name: 'Remove Sam' }).click();
	await owner.getByText('Sam', { exact: true }).waitFor({ state: 'detached' });

	assert.equal((await call(errata, token, 'GET', 'notes')).status, 401);
	assert.equal((await call(errata, code.split('#')[1], 'GET', 'me')).status, 401);
	await mate.goto(errata.url);
	await mate.waitForURL('**/login**');
	await mate.getByRole('button', { name: 'Sign in with a passkey' }).click();
	await mate.getByRole('alert').waitFor();
	assert.equal((await api(owner, 'GET', `notes/${id}`)).body.note.author, 'Sam');
});

test('handing over ownership, and recovering a lost passkey', async () => {
	const { url } = (await api(owner, 'POST', 'invites')).body;
	const alex = await newPerson(browser);
	await joinWith(alex, url, 'Alex');
	await owner.goto(`${errata.url}/people`);
	await owner.getByRole('button', { name: 'Actions for Alex' }).click();
	await owner.getByRole('menuitem', { name: 'Make owner' }).click();
	await owner.getByRole('button', { name: 'Make owner' }).click();
	await owner.getByText('Only the owner can invite or remove people.').waitFor();
	assert.equal((await api(owner, 'POST', 'invites')).status, 403);
	assert.equal((await api(alex.page, 'POST', 'invites')).status, 201);

	const output = await errata.cli('owner-link');
	assert.match(output, /add a new passkey for Alex/);
	const laptop = await newPerson(browser);
	const link = output.match(/http\S+/)[0];
	await joinWith(laptop, link);
	await laptop.page.goto(`${errata.url}/people`);
	await laptop.page.getByRole('button', { name: 'Invite someone' }).waitFor();
	await laptop.page.goto(link);
	await laptop.page.getByText('Invalid link').waitFor();
});
