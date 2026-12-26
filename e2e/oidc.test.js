import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import Provider from 'oidc-provider';
import { api, call, launch, screenshot, startErrata } from './helpers.js';

/** People in the identity provider, by the name they sign in with. */
const directory = {
	ada: { groups: ['errata-admins'] },
	bob: { groups: [] }
};

let idp, errata, browser;

before(async () => {
	let origin;
	const provider = () =>
		new Provider(origin, {
			clients: [
				{
					client_id: 'errata',
					client_secret: 'secret',
					redirect_uris: [`${errata.url}/api/auth/callback/oidc`],
					grant_types: ['authorization_code', 'refresh_token'],
					token_endpoint_auth_method: 'client_secret_post'
				}
			],
			claims: { openid: ['sub'], profile: ['name', 'groups'], email: ['email'] },
			issueRefreshToken: async () => true,
			findAccount: (_, id) =>
				directory[id] && {
					accountId: id,
					claims: () => ({ sub: id, name: id, email: `${id}@example.com`, ...directory[id] })
				}
		});
	// The provider needs Errata's address and the other way around, so listen first.
	const { createServer } = await import('node:http');
	let handle = (_, response) => response.writeHead(503).end();
	idp = createServer((request, response) => handle(request, response)).listen(0);
	origin = `http://localhost:${idp.address().port}`;
	errata = await startErrata(`
[auth]
mode = "oidc"
[auth.oidc]
name = "Test ID"
issuer = "${origin}"
client_id = "errata"
client_secret = "secret"
admin_group = "errata-admins"
recheck_minutes = 0.02
`).catch((error) => {
		throw error;
	});
	handle = provider().callback();
	browser = await launch();
});

after(async () => {
	await browser?.close();
	await errata?.stop();
	idp?.closeAllConnections();
	idp?.close();
});

async function signIn(name) {
	const context = await browser.newContext();
	const page = await context.newPage();
	await page.goto(errata.url);
	await page.getByRole('button', { name: 'Continue with Test ID' }).click();
	await page.locator('input[name=login]').fill(name);
	await page.locator('input[name=password]').fill('x');
	await page.locator('button[type=submit]').click();
	await page.waitForURL('**/interaction/**');
	await page.locator('button[type=submit]').click();
	await page.waitForURL(`${errata.url}/**`);
	return page;
}

test('groups decide who is an admin', async () => {
	const ada = await signIn('ada');
	await ada.waitForURL('**/notes');
	await ada.goto(`${errata.url}/people`);
	await ada.getByText('Your identity provider manages access and admin roles').waitFor();
	await ada.getByText('You, Admin').waitFor();
	await screenshot(ada, '40-oidc-people');
	const { project } = (await api(ada, 'POST', 'projects', { name: 'Shared' })).body;
	assert.equal((await api(ada, 'POST', 'invites')).status, 400, 'there is nothing to invite to');

	const bob = await signIn('bob');
	assert.equal((await api(bob, 'DELETE', `projects/${project.id}`)).status, 403);
	assert.equal((await api(ada, 'DELETE', `projects/${project.id}`)).status, 204);
});

test('losing access in the identity provider ends it here, and getting it back restores it', async () => {
	const bob = await signIn('bob');
	const { token } = (
		await api(bob, 'POST', 'tokens', { name: 'script', projects: null, canWrite: false })
	).body;
	await new Promise((resolve) => setTimeout(resolve, 4000));
	assert.equal((await call(errata, token, 'GET', 'notes')).status, 200, 'rechecks do no harm');

	const { bob: record } = directory;
	delete directory.bob;
	const deadline = Date.now() + 20_000;
	while ((await call(errata, token, 'GET', 'notes')).status === 200) {
		assert.ok(Date.now() < deadline, `still has access:\n${errata.log()}`);
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
	await bob.goto(`${errata.url}/notes`);
	await bob.waitForURL('**/login**');

	directory.bob = record;
	await signIn('bob');
	assert.equal((await call(errata, token, 'GET', 'notes')).status, 200);
});

test('sharing an email address does not mean sharing an account', async () => {
	directory.mallory = { groups: [], email: 'ada@example.com' };
	const mallory = await signIn('mallory');
	await mallory.waitForURL('**/notes');
	await mallory.goto(`${errata.url}/people`);
	await mallory.getByText('mallory', { exact: true }).waitFor();
	await mallory.getByText('ada', { exact: true }).waitFor();
	assert.equal((await api(mallory, 'DELETE', 'projects/none')).status, 403);
});

test('a group change arrives without signing in again', async () => {
	const bob = await signIn('bob');
	assert.equal((await api(bob, 'DELETE', 'projects/none')).status, 403);
	directory.bob.groups.push('errata-admins');
	const deadline = Date.now() + 20_000;
	while ((await api(bob, 'DELETE', 'projects/none')).status !== 404) {
		assert.ok(Date.now() < deadline, `still a member:\n${errata.log()}`);
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
});
