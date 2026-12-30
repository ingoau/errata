import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import {
	launch,
	newPerson,
	pasteImage,
	screenshot,
	startErrata,
	startExample
} from './helpers.js';

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };

let errata, example, browser, owner, code;

before(async () => {
	[errata, example, browser] = await Promise.all([
		startErrata(),
		startExample(),
		launch()
	]);
	owner = await newPerson(browser);
});

after(async () => {
	await browser?.close();
	example?.stop();
	await errata?.stop();
});

test('the owner claims the server with the link from the logs', async () => {
	const { page } = owner;
	const link = errata.log().match(/http\S+\/join\/\S+/)[0];
	await page.goto(errata.url);
	await page.getByText('This server has no owner yet').waitFor();
	await page.goto(link);
	await page.getByLabel('Your name').fill('Ingo');
	await screenshot(page, '01-claim');
	await page.getByRole('button', { name: 'Create passkey' }).click();
	await page.waitForURL('**/notes');
	await page.getByText('Create your first project').waitFor();
	await screenshot(page, '02-first-run');

	await page.goto(link);
	await page.getByText('Invalid link').waitFor();
});

test('they can sign out and back in', async () => {
	const { page } = owner;
	await page.goto(errata.url);
	await page.getByRole('button', { name: 'Your account' }).click();
	await page.getByRole('menuitem', { name: 'Sign out' }).click();
	await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
	await page.waitForURL('**/notes');
});

test('a project and a device', async () => {
	const { page } = owner;
	await page.getByRole('link', { name: 'Create project' }).click();
	await page.getByLabel('Project name').fill('Tea timer');
	await page.getByRole('button', { name: 'Create project' }).click();
	await page.getByRole('heading', { name: 'Tea timer' }).waitFor();
	await page.getByRole('button', { name: 'Add device' }).click();
	await page.getByLabel('Device name').fill('Work laptop');
	await page.getByRole('dialog').getByRole('button', { name: 'Add device' }).click();
	await page.getByRole('img', { name: 'Connection QR code' }).waitFor();
	code = await page.getByLabel('Connection code').textContent();
	assert.match(code, /^http.*\/connect#ed_/);
	await screenshot(page, '03-add-device');
	await page.getByRole('button', { name: 'Done' }).click();
});

test('a note from the example app', async () => {
	const { page, problems } = await newPerson(browser);
	await page.goto(example.url);
	const original = await page.evaluate(() => console.log.toString());
	assert.match(original, /native code/, 'nothing is wrapped while it is off');

	await page.getByLabel('Errata').check();
	await page.getByRole('button', { name: 'Start' }).click();
	await page.getByRole('button', { name: 'Break something' }).click();
	await page.keyboard.press('Alt+Shift+KeyF');

	const dialog = page.locator('errata-dialog');
	await dialog.getByLabel('Connection code').fill('nonsense');
	await dialog.getByRole('button', { name: 'Connect' }).click();
	await dialog.getByText('Invalid connection code').waitFor();
	await screenshot(page, '04-sdk-connect');
	await dialog.getByLabel('Connection code').fill(code);
	await dialog.getByRole('button', { name: 'Connect' }).click();

	await dialog.getByText('Goes to Tea timer as Work laptop').waitFor();
	await dialog
		.getByRole('textbox', { name: 'Note' })
		.fill('The timer jumps when I switch tabs\n\nStart it, look at another tab for a minute, come back.');
	await dialog.locator('input[type=file]').setInputFiles({
		name: 'steps.txt',
		mimeType: 'text/plain',
		buffer: Buffer.from('1. Start\n2. Switch tab\n3. Come back')
	});
	assert.equal(await dialog.getByLabel('Share tea.json with project').isChecked(), false);
	await dialog.getByLabel('Share steps.txt with project').check();
	await screenshot(page, '05-sdk-form');
	await dialog.getByRole('button', { name: 'Send note' }).click();
	await dialog.getByText('Sent').waitFor();
	await screenshot(page, '06-sdk-sent');
	await dialog.waitFor({ state: 'detached' });
	assert.deepEqual(problems.length, 1, `only the error the example throws: ${problems}`);
	await page.context().close();
});

test('the note in the dashboard, wide and narrow', async () => {
	const { page } = owner;
	await page.goto(`${errata.url}/notes`);
	await page.getByRole('link', { name: /The timer jumps/ }).click();
	await page.getByRole('heading', { name: 'The timer jumps when I switch tabs' }).waitFor();
	for (const text of ['1.4.2', '3f9c2ab', example.url, 'steps.txt', 'secondsLeft']) {
		await page.locator('main').getByText(text).first().waitFor();
	}
	const steps = page.locator('li').filter({ has: page.getByRole('link', { name: 'steps.txt', exact: true }) }).last();
	await steps.getByText('2. Switch tab').waitFor();
	await steps.locator('.cm-lineNumbers').waitFor();
	const json = page.locator('.cm-content[aria-label="tea.json"]');
	await json.locator('.cm-line span').first().waitFor();
	assert.equal(await steps.getByRole('button', { name: 'Share steps.txt with project' }).getAttribute('aria-pressed'), 'true');
	await steps.getByRole('button', { name: 'Share steps.txt with project' }).click();
	await steps.locator('[aria-pressed=false]').waitFor();
	await steps.getByLabel('Word wrap').check();
	await steps.locator('.cm-lineWrapping').waitFor();
	await steps.getByRole('button', { name: 'Find', exact: true }).click();
	await steps.locator('.cm-search input').first().pressSequentially('Switch');
	await steps.locator('.cm-searchMatch').first().waitFor();
	await page.keyboard.press('Escape');
	await steps.getByText('Edit text').click();
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.insertText('Updated steps');
	await steps.getByText('Save changes').click();
	await steps.getByText('Edit text').waitFor();
	await page.reload();
	await page.getByText('Updated steps').waitFor();
	await screenshot(page, '07-note-desktop');

	await page.setViewportSize(PHONE);
	await screenshot(page, '08-note-phone');
	await page.goto(`${errata.url}/notes`);
	await page.getByRole('link', { name: /The timer jumps/ }).waitFor();
	await screenshot(page, '09-list-phone');
	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth - document.documentElement.clientWidth
	);
	assert.equal(overflow, 0, 'nothing sticks out sideways');
	await page.setViewportSize(DESKTOP);
});

test('status and comments in the dashboard', async () => {
	const { page } = owner;
	await page.goto(`${errata.url}/notes/1`);
	await page.getByRole('radio', { name: 'In progress' }).click();
	await page.getByText('Ingo marked this in progress').waitFor();
	const { height } = await page.getByLabel('Add a comment').boundingBox();
	assert.ok(height > 80, 'there is room for a few lines before typing');
	await page.getByLabel('Add a comment').fill('Probably setInterval being throttled.');
	await page.locator('form input[type=file]').setInputFiles({
		name: 'trace.json',
		mimeType: 'application/json',
		buffer: Buffer.from('{"throttled":true}')
	});
	await page.getByLabel('Add a comment').focus();
	await pasteImage(page);
	await page.getByRole('button', { name: 'Remove image.png' }).waitFor();
	await page.getByRole('button', { name: 'Comment', exact: true }).click();
	await page.getByRole('link', { name: 'trace.json' }).waitFor();
	await page.getByRole('button', { name: 'View image.png' }).waitFor();
	await screenshot(page, '10-comment');
});

test('large files start with an inline range and expand into a virtualised editor', async () => {
	const { page } = owner;
	const file = await page.evaluate(async () => {
		const id = crypto.randomUUID();
		const body = '0123456789'.repeat(99) + '\n';
		const contents = body.repeat(9000) + 'end of file';
		const response = await fetch('/api/v1/notes/1/comments', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				id: crypto.randomUUID(),
				attachments: [{ id, name: 'large.bin', size: contents.length }]
			})
		});
		if (!response.ok) throw new Error(await response.text());
		const path = `/api/v1/attachments/${id}`;
		const upload = await fetch(path, { method: 'PUT', body: contents });
		if (!upload.ok) throw new Error(await upload.text());
		return path;
	});
	const preview = page.waitForResponse((response) => response.url().endsWith(file));
	await page.reload();
	const response = await preview;
	assert.equal(response.status(), 206);
	assert.equal(response.headers()['content-length'], '262144');
	const row = page.locator('li').filter({ has: page.getByRole('link', { name: 'large.bin' }) }).last();
	await row.getByText('Load full text').click();
	await row.getByText('Edit text').click();
	await page.keyboard.press('ControlOrMeta+End');
	await row.getByText('end of file').waitFor();
	assert.ok(await row.locator('.cm-line').count() < 500);
	await row.getByRole('button', { name: 'Cancel', exact: true }).click();
});
