import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { api, claim, joinWith, newPerson, launch, screenshot, startErrata } from './helpers.js';

let errata, browser, page, note;

before(async () => {
	[errata, browser] = await Promise.all([startErrata(), launch()]);
	({ page } = await claim(errata, browser));
	const { project } = (await api(page, 'POST', 'projects', { name: 'Tea timer' })).body;
	const png =
		'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
	const attachment = {
		id: randomUUID(),
		name: 'screenshot.png',
		type: 'image/png',
		size: Buffer.from(png, 'base64').length
	};
	const text = { id: randomUUID(), name: 'steps.txt', type: 'application/octet-stream', size: 5 };
	note = (
		await api(page, 'POST', 'notes', {
			id: randomUUID(),
			projectId: project.id,
			body: 'Timer jumps\nWhen switching tabs',
			context: { appVersion: '1.4.2', commit: '3f9c2ab', screen: '/timer' },
			attachments: [attachment, text]
		})
	).body.id;
	await page.evaluate(
		async ([png, image, text]) => {
			const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
			const type = { 'content-type': 'application/octet-stream' };
			await fetch(`/api/v1/attachments/${image}`, { method: 'PUT', headers: type, body: bytes });
			await fetch(`/api/v1/attachments/${text}`, { method: 'PUT', headers: type, body: 'hello' });
		},
		[png, attachment.id, text.id]
	);
});

after(async () => {
	await browser?.close();
	await errata?.stop();
});

/** The part of an MCP client that a person sees: it opens a browser and waits for the answer. */
class Provider {
	redirectUrl = 'http://localhost:43210/callback';
	clientMetadata = {
		client_name: 'Test Agent',
		redirect_uris: [this.redirectUrl],
		grant_types: ['authorization_code', 'refresh_token'],
		token_endpoint_auth_method: 'none'
	};
	state = () => 'some-state';
	clientInformation = () => this.client;
	saveClientInformation = (client) => void (this.client = client);
	tokens = () => this.saved;
	saveTokens = (tokens) => void (this.saved = tokens);
	redirectToAuthorization = (url) => void (this.authorizationUrl = url);
	saveCodeVerifier = (verifier) => void (this.verifier = verifier);
	codeVerifier = () => this.verifier;
}

async function connect(provider, mode) {
	const transport = new StreamableHTTPClientTransport(new URL(`${errata.url}/mcp`), {
		authProvider: provider
	});
	const client = new Client(
		{ name: 'test', version: '1' },
		{ versionNegotiation: { mode: mode ?? 'auto' } }
	);
	await client.connect(transport);
	return client;
}

const textOf = (result) =>
	result.content
		.filter((part) => part.type === 'text')
		.map((part) => part.text)
		.join('\n');

const provider = new Provider();
let client;

test('connecting: paste the address, sign in, approve', async () => {
	await assert.rejects(connect(provider), /unauthorized/i);
	assert.ok(provider.authorizationUrl, 'the client found out where to send the person');

	// Signed out, so the sign-in page has to come first and then carry on.
	await page.context().clearCookies();
	await page.goto(provider.authorizationUrl.href);
	await page.getByText('Sign in to connect your agent').waitFor();
	await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
	await page.getByRole('heading', { name: 'Connect Test Agent?' }).waitFor();
	await page.getByText('Test Agent on behalf of Ingo').waitFor();
	await screenshot(page, '20-authorize');

	const landing = (url) => url.href.startsWith(provider.redirectUrl);
	await page.route(landing, (route) => route.fulfill({ body: 'Connected' }));
	await page.getByRole('button', { name: 'Approve' }).click();
	await page.waitForURL(landing);
	const transport = new StreamableHTTPClientTransport(new URL(`${errata.url}/mcp`), {
		authProvider: provider
	});
	await transport.finishAuth(new URL(page.url()).searchParams);
	assert.ok(provider.saved.refresh_token, 'it can stay connected');
	client = await connect(provider);
	assert.equal(client.getProtocolEra?.() ?? 'modern', 'modern');
});

test('reading notes', async () => {
	const { tools } = await client.listTools();
	assert.deepEqual(
		tools.map((tool) => tool.name).sort(),
		[
			'add_comment',
			'get_attachment',
			'get_note',
			'list_notes',
			'list_projects',
			'replace_attachment_text',
			'set_attachment_sharing',
			'set_note_status'
		]
	);
	const projects = await client.callTool({ name: 'list_projects', arguments: {} });
	assert.match(textOf(projects), /Tea timer: 1 not done/);
	const list = await client.callTool({ name: 'list_notes', arguments: { search: 'jumps' } });
	assert.match(textOf(list), new RegExp(`#${note} \\[bug, open\\] Tea timer: Timer jumps`));

	const read = await client.callTool({ name: 'get_note', arguments: { note_id: note } });
	for (const text of ['When switching tabs', '1.4.2', '3f9c2ab', 'screenshot.png', 'private']) {
		assert.ok(textOf(read).includes(text), text);
	}
	const image = await client.callTool({
		name: 'get_attachment',
		arguments: { attachment_id: textOf(read).match(/screenshot\.png.*attachment_id: (\S+)/)[1] }
	});
	assert.ok(image.content.some((part) => part.type === 'image' && part.mimeType === 'image/png'));

	const id = textOf(read).match(/steps\.txt.*attachment_id: (\S+)/)[1];
	const file = await client.callTool({ name: 'get_attachment', arguments: { attachment_id: id } });
	assert.match(textOf(file), /hello/);
	assert.doesNotMatch(textOf(file), /signature=|Download:/);
	assert.equal((await fetch(`${errata.url}/api/v1/attachments/${id}`)).status, 401);
	await page.goto(`${errata.url}/notes/${note}`);
	await page.getByText('Edit text').click();
	const editor = page.locator('.cm-content');
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.insertText('local draft');
	const version = textOf(file).match(/version: (\S+)/)[1];
	const replace = (contents) => client.callTool({
		name: 'replace_attachment_text', arguments: { attachment_id: id, contents, version }
	});
	assert.ok(!(await replace('updated')).isError);
	assert.ok((await replace('stale')).isError);
	await page.getByText('Save changes').click();
	await page.getByText('This file has changed', { exact: false }).waitFor();
	assert.match(await editor.innerText(), /local draft/);
	await page.getByRole('button', { name: 'Cancel', exact: true }).click();
	await page.reload();
	await editor.getByText('updated').waitFor();
	const edited = await client.callTool({ name: 'get_attachment', arguments: { attachment_id: id } });
	assert.match(textOf(edited), /updated/);

	const missing = await client.callTool({ name: 'get_note', arguments: { note_id: 999 } });
	assert.ok(missing.isError);
	assert.match(textOf(missing), /Note #999 not found/);
});

test('an agent sees exactly the files shared with its user', async () => {
	await page.goto(errata.url);
	const invite = (await api(page, 'POST', 'invites')).body.url;
	const person = await newPerson(browser);
	await joinWith(person, invite, 'Another user');
	const id = randomUUID();
	await api(person.page, 'POST', `notes/${note}/comments`, {
		id: randomUUID(), body: 'See file', attachments: [{ id, name: 'other.bin', size: 6 }]
	});
	await person.page.evaluate((id) =>
		fetch(`/api/v1/attachments/${id}`, { method: 'PUT', body: 'secret' }), id);
	const read = () => client.callTool({ name: 'get_note', arguments: { note_id: note } });
	const get = () => client.callTool({ name: 'get_attachment', arguments: { attachment_id: id } });
	assert.doesNotMatch(textOf(await read()), /other\.bin/);
	assert.ok((await get()).isError);
	await api(person.page, 'PATCH', `attachments/${id}`, { shared: true });
	assert.match(textOf(await read()), /other\.bin/);
	assert.match(textOf(await get()), /secret/);
	assert.ok((await client.callTool({
		name: 'replace_attachment_text', arguments: { attachment_id: id, contents: 'changed' }
	})).isError);
	assert.ok((await client.callTool({
		name: 'set_attachment_sharing', arguments: { attachment_id: id, shared: false }
	})).isError);
	await api(person.page, 'PATCH', `attachments/${id}`, { shared: false });
	assert.ok((await get()).isError);
	await person.context.close();
});

test('changing notes is credited to the agent', async () => {
	await client.callTool({
		name: 'set_note_status',
		arguments: { note_id: note, status: 'in_progress' }
	});
	await client.callTool({
		name: 'add_comment',
		arguments: { note_id: note, body: 'Switched to timestamps.' }
	});
	await page.goto(`${errata.url}/notes/${note}`);
	await page.getByText('Test Agent on behalf of Ingo marked this in progress').waitFor();
	await page.getByText('Switched to timestamps.').waitFor();
	await screenshot(page, '21-agent-comment');
});

test('clients that only speak the 2025 protocol work too', async () => {
	const legacy = await connect(provider, 'legacy');
	const list = await legacy.callTool({ name: 'list_notes', arguments: {} });
	assert.match(textOf(list), /Timer jumps/);
	await legacy.close();
});

test('agents stay connected when the person signs out of the browser', async () => {
	await page.goto(errata.url);
	await page.getByRole('button', { name: 'Your account' }).click();
	await page.getByRole('menuitem', { name: 'Sign out' }).click();
	await page.waitForURL('**/login');
	const response = await fetch(`${errata.url}/api/auth/oauth2/token`, {
		method: 'POST',
		body: new URLSearchParams({
			grant_type: 'refresh_token',
			refresh_token: provider.saved.refresh_token,
			client_id: provider.client.client_id,
			resource: `${errata.url}/mcp`
		})
	});
	assert.equal(response.status, 200);
	provider.saved = await response.json();
	const list = await client.callTool({ name: 'list_notes', arguments: {} });
	assert.match(textOf(list), /Timer jumps/);
	await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
	await page.waitForURL('**/notes');
});

test('disconnecting takes effect at once', async () => {
	await page.goto(`${errata.url}/settings`);
	await page.getByText('writes as “Test Agent on behalf of Ingo”').waitFor();
	await screenshot(page, '22-settings');
	await page.getByRole('button', { name: 'Disconnect' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Disconnect' }).click();
	await page.getByText('Test Agent on behalf of Ingo').waitFor({ state: 'detached' });
	await assert.rejects(client.callTool({ name: 'list_notes', arguments: {} }));
	const response = await fetch(`${errata.url}/mcp`, {
		method: 'POST',
		headers: { authorization: `Bearer ${provider.saved.access_token}` },
		body: '{}'
	});
	assert.equal(response.status, 401);
	assert.match(response.headers.get('www-authenticate'), /resource_metadata=/);
});
