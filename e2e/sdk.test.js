import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import server from '../server/package.json' with { type: 'json' };
import {
	api,
	claim,
	joinWith,
	launch,
	newPerson,
	pasteImage,
	screenshot,
	startErrata,
	startExample
} from './helpers.js';

let errata, example, browser, owner, code, otherCode;

before(async () => {
	[errata, example, browser] = await Promise.all([startErrata(), startExample(), launch()]);
	owner = (await claim(errata, browser)).page;
	code = await addDevice('Tea timer', 'Laptop');
	otherCode = await addDevice('Coffee timer', 'Laptop');
});

after(async () => {
	await browser?.close();
	example?.stop();
	await errata?.stop();
});

const devices = {};
const connections = new Map();
async function addDevice(project, name) {
	const created = (await api(owner, 'POST', 'projects', { name: project })).body;
	const id = created.project?.id;
	const { body } = await api(owner, 'POST', `projects/${id}/devices`, { name });
	devices[project] = body.device.id;
	const token = body.code.split('#')[1];
	const me = await (await fetch(`${errata.url}/api/v1/me`, {
		headers: { authorization: `Bearer ${token}` }
	})).json();
	connections.set(body.code, JSON.stringify({
		connection: { server: errata.url, token }, target: { server: errata.url, ...me }
	}));
	return body.code;
}

/** A browser with Errata switched on and connected. */
async function visitor(options, connection = code) {
	const { page, context, problems } = await newPerson(browser, options);
	await context.addInitScript(
		([connection]) => {
			localStorage.setItem('errata.enabled', '1');
			if (!localStorage.getItem('errata.connection')) {
				localStorage.setItem('errata.connection', connection);
			}
		},
		[connections.get(connection)]
	);
	await page.goto(example.url);
	return { page, context, problems, dialog: page.locator('errata-dialog') };
}

async function write({ page, dialog }, text, file) {
	await page.keyboard.press('Alt+Shift+KeyF');
	await dialog.getByRole('textbox', { name: 'Note' }).fill(text);
	if (file) {
		await dialog.locator('input[type=file]').setInputFiles({
			name: 'file.txt',
			mimeType: 'text/plain',
			buffer: Buffer.from(file)
		});
	}
	await dialog.getByRole('button', { name: 'Send note' }).click();
}

async function close(dialog) {
	await dialog.getByRole('button', { name: 'Close' }).last().click();
	await dialog.waitFor({ state: 'detached' });
}

async function arrived(title) {
	const deadline = Date.now() + 15_000;
	while (Date.now() < deadline) {
		const { notes } = (await api(owner, 'GET', 'notes')).body;
		const found = notes.filter((note) => note.title === title);
		if (found.length) {
			const { body } = await api(owner, 'GET', `notes/${found[0].id}`);
			const note = body.note ?? body;
			if (note.attachments.every((file) => file.uploaded)) return { note, count: found.length };
		}
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
	throw new Error(`${title} never arrived`);
}

const queued = (page) =>
	page.evaluate(
		() =>
			new Promise((resolve) => {
				indexedDB.open('errata').onsuccess = ({ target }) => {
					const request = target.result.transaction('notes').objectStore('notes').count();
					request.onsuccess = () => resolve(request.result);
				};
			})
	);

test('the dashboard switch stays off when browser storage refuses the change', async (t) => {
	const page = await owner.context().newPage();
	t.after(() => page.close());
	await page.goto(errata.url + '/settings');
	const toggle = page.getByRole('checkbox', { name: 'Enable Errata in this browser' });
	await toggle.waitFor();
	await page.evaluate(() => {
		Storage.prototype.setItem = () => { throw new DOMException('Storage blocked', 'SecurityError'); };
	});
	await toggle.click();
	await page.getByText('Allow browser storage to change this setting.').waitFor();
	assert.equal(await toggle.isChecked(), false);
});

test('the dashboard switch can turn off even when the SDK fails to load', async (t) => {
	const page = await owner.context().newPage();
	t.after(() => page.close());
	await page.goto(errata.url + '/settings');
	const toggle = page.getByRole('checkbox', { name: 'Enable Errata in this browser' });
	await toggle.waitFor();
	// Enable from a second tab after the dashboard loads so only the lazy SDK import fails.
	await page.route('**/*.js', (route) => route.abort());
	const failed = page.waitForEvent('requestfailed', (request) => request.resourceType() === 'script');
	await owner.evaluate(() => localStorage.setItem('errata.enabled', '1'));
	await failed;
	await toggle.uncheck();
	await page.waitForFunction(() => !localStorage.getItem('errata.enabled'), null, { timeout: 3000 });
	assert.equal(await toggle.isChecked(), false);
	assert.equal(await page.getByRole('button', { name: 'Note about Errata' }).count(), 0);
});

test('the dashboard can send a note about itself to a chosen project', async () => {
	const dialog = owner.locator('errata-dialog');
	const toggle = owner.getByRole('checkbox', { name: 'Enable Errata in this browser' });
	await owner.goto(errata.url + '/settings');
	assert.equal(await toggle.isChecked(), false);
	await owner.keyboard.press('Alt+Shift+KeyF');
	assert.equal(await dialog.count(), 0);
	await toggle.check();
	await owner.getByRole('button', { name: 'Note about Errata' }).click();
	await dialog.getByLabel('Connection code').fill(code);
	await dialog.getByRole('button', { name: 'Connect', exact: true }).click();
	await dialog.getByText('Goes to Tea timer as Laptop.').waitFor();
	await close(dialog);

	await owner.goto(errata.url + '/notes?search=private#fragment');
	await owner.getByRole('button', { name: 'Your account' }).click();
	await owner.getByRole('menuitem', { name: 'Note about Errata' }).click();
	await dialog.getByLabel('Note', { exact: true }).fill('A note about the dashboard');
	await dialog.getByRole('button', { name: 'Send note' }).click();
	await dialog.waitFor({ state: 'detached' });
	const { note } = await arrived('A note about the dashboard');
	assert.equal(note.projectId, JSON.parse(connections.get(code)).target.projectId);
	assert.equal(note.context.screen, '/notes');
	assert.equal(note.context.appVersion, server.version);
	assert.deepEqual(note.attachments, []);

	await owner.goto(errata.url + '/settings');
	assert.equal(await toggle.isChecked(), true);
	await owner.keyboard.press('Alt+Shift+KeyF');
	await close(dialog);
	await toggle.uncheck();
	await owner.getByRole('button', { name: 'Note about Errata' }).waitFor({ state: 'detached' });
	await owner.keyboard.press('Alt+Shift+KeyF');
	assert.equal(await dialog.count(), 0);
});

test('keyboard shortcuts switch the note kind without disturbing the draft', async () => {
	const { page, context, dialog } = await visitor();
	const note = dialog.getByRole('textbox', { name: 'Note' });
	const selected = (name) => dialog.getByRole('radio', { name, checked: true }).waitFor({ state: 'attached' });
	await page.keyboard.press('Alt+Shift+KeyF');
	await note.waitFor();
	await selected('Bug');
	await note.blur();
	await page.keyboard.press('Alt+Shift+KeyF');
	await selected('Idea');
	await page.keyboard.press('Alt+Shift+Digit1');
	await note.fill('Keep my selection');
	await note.evaluate((field) => field.setSelectionRange(5, 7));
	await selected('Bug');

	const hints = dialog.locator('.kinds kbd');
	assert.equal(await hints.count(), 0);
	await page.keyboard.down('Alt');
	await page.keyboard.down('Shift');
	assert.deepEqual(await hints.allTextContents(), ['1', '2', '3']);
	await page.keyboard.down('KeyF');
	await page.keyboard.down('KeyF'); // Auto-repeat must not cycle twice.
	await page.keyboard.up('KeyF');
	await selected('Idea');
	for (const [key, kind] of [
		['KeyF', 'Other'], ['KeyF', 'Bug'], ['Digit3', 'Other'], ['Digit1', 'Bug'], ['Digit2', 'Idea']
	]) {
		await page.keyboard.press(key);
		await selected(kind);
	}
	await page.keyboard.up('Shift');
	assert.equal(await hints.count(), 0);
	await page.keyboard.up('Alt');
	await page.keyboard.type('this');
	assert.equal(await note.inputValue(), 'Keep this selection');
	await page.keyboard.press('Control+Enter');
	const { note: sent } = await arrived('Keep this selection');
	assert.equal(sent.kind, 'idea');
	await context.close();
});

test('a note written while the server is away is sent after a reload', async () => {
	const person = await visitor();
	const { page, context, dialog } = person;
	await context.route(`${errata.url}/**`, (route) => route.abort());
	await write(person, 'Written offline', 'hello');
	await dialog.getByText('Saved in this browser.').waitFor();
	await screenshot(page, '50-sdk-saved');
	assert.equal(await queued(page), 1);

	await context.unroute(`${errata.url}/**`);
	await page.reload();
	const { note } = await arrived('Written offline');
	assert.deepEqual(note.attachments.map(({ name }) => name).sort(), ['file.txt', 'tea.json']);
	while (await queued(page)) await page.waitForTimeout(100);
	await context.close();
});

test('it is also sent as soon as the network is back, without a reload', async () => {
	const person = await visitor();
	const { context, dialog } = person;
	await write(person, 'Warm up');
	await dialog.getByText('Sent').waitFor();
	await dialog.waitFor({ state: 'detached' });
	await context.setOffline(true);
	await write(person, 'In a tunnel');
	await dialog.getByText('Saved in this browser.').waitFor();
	await dialog.getByRole('button', { name: 'Close' }).last().click();
	await context.setOffline(false);
	await arrived('In a tunnel');
	await context.close();
});

test('the form opens even if the app was offline before it was ever used', async () => {
	const person = await visitor();
	const { page, context, dialog } = person;
	await page.waitForFunction(
		() => performance.getEntriesByType('resource').some(({ name }) => name.endsWith('/dialog.js'))
	);
	await page.waitForLoadState('networkidle');
	await context.setOffline(true);
	await write(person, 'Offline from the start');
	await dialog.getByText('Saved in this browser.').waitFor();
	await context.setOffline(false);
	await arrived('Offline from the start');
	await context.close();
});

test('only the selected files are sent and screen capture is never requested', async () => {
	const { page, context, dialog } = await visitor();
	await page.evaluate(() => {
		navigator.mediaDevices.getDisplayMedia = () => { window.captured = true; };
	});
	await page.keyboard.press('Alt+Shift+KeyF');
	await dialog.getByRole('button', { name: 'Remove tea.json' }).click();
	await dialog.getByLabel('Note', { exact: true }).fill('No automatic files');
	await dialog.getByRole('button', { name: 'Send note' }).click();
	await dialog.getByText('Sent').waitFor();
	const { note } = await arrived('No automatic files');
	assert.deepEqual(note.attachments, []);
	assert.ok(!('logs' in note) && !('data' in note));
	assert.equal(await page.evaluate(() => !!window.captured), false);
	await context.close();
});

test('pending notes can be looked at, sent and deleted from the form', async () => {
	const phone = { viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true };
	const person = await visitor(phone);
	const { page, context, dialog } = person;
	const saved = dialog.getByText('Saved in this browser.');
	await context.route(`${errata.url}/**`, (route) => route.abort());
	await write(person, 'The pause button is hard to hit with wet hands');
	await saved.waitFor();
	await close(dialog);
	await write(person, 'Written by mistake', 'hello');
	await saved.waitFor();
	await close(dialog);

	await page.keyboard.press('Alt+Shift+KeyF');
	await dialog.getByRole('textbox', { name: 'Note' }).fill('A third one');
	await screenshot(page, '55-sdk-with-pending');
	await dialog.getByRole('button', { name: '2 pending notes' }).click();
	const items = dialog.getByRole('listitem');
	await items.nth(1).waitFor();
	assert.match(await items.nth(0).innerText(), /^The pause button .*\n.*, 1 attachment/);
	await dialog.getByRole('button', { name: 'Send now' }).click();
	await dialog.getByText('Could not reach').waitFor();
	await screenshot(page, '56-sdk-pending');

	const mistake = items.filter({ hasText: 'Written by mistake' });
	await mistake.getByRole('button', { name: 'Delete' }).click();
	assert.equal(await queued(page), 2, 'deleting asks first');
	await mistake.getByRole('button', { name: 'Confirm delete' }).click();
	await mistake.waitFor({ state: 'detached' });

	await context.unroute(`${errata.url}/**`);
	await dialog.getByRole('button', { name: 'Send now' }).click();
	await dialog.getByText('No pending notes.').waitFor();
	await arrived('The pause button is hard to hit with wet hands');
	const { notes } = (await api(owner, 'GET', 'notes')).body;
	assert.ok(!notes.some(({ title }) => title === 'Written by mistake'));

	await dialog.getByRole('button', { name: 'Back' }).click();
	assert.equal(await dialog.getByRole('textbox', { name: 'Note' }).inputValue(), 'A third one');
	assert.equal(await dialog.getByRole('button', { name: /pending/ }).count(), 0);
	await context.close();
});

test('an upload that breaks halfway carries on without a duplicate', async () => {
	const person = await visitor();
	const { page, context, dialog } = person;
	let uploads = 0;
	await context.route('**/api/v1/attachments/**', (route) =>
		route.request().method() === 'PUT' && ++uploads === 2 ? route.abort() : route.continue()
	);
	await write(person, 'Broken halfway', 'second file');
	await dialog.getByText('Saved in this browser.').waitFor();
	await page.reload();
	const { note, count } = await arrived('Broken halfway');
	assert.equal(note.attachments.length, 2);
	assert.equal(count, 1);
	await context.close();
});

test('a new project cannot receive pending files, but a replacement code can resume them', async () => {
	const person = await visitor();
	const { page, context, dialog } = person;
	// The note itself still arrives, then the device is revoked before its files do.
	let revoked = false;
	await context.route('**/api/v1/attachments/**', async (route) => {
		if (!revoked) await api(owner, 'DELETE', `devices/${devices['Tea timer']}`);
		revoked = true;
		await route.continue();
	});
	await write(person, 'Revoked halfway', 'precious');
	await dialog.getByText('Saved in this browser. Connect again to send it.').waitFor();
	await screenshot(page, '57-sdk-revoked-saved');
	await dialog.getByRole('button', { name: 'Connect again' }).click();
	await dialog.getByText('1 pending note can only be sent').waitFor();
	await dialog.getByLabel('Connection code').fill(otherCode);
	await dialog.getByRole('button', { name: 'Connect', exact: true }).click();
	await dialog.getByText('Connect to the original server').waitFor();
	assert.equal(await queued(page), 1);
	const { notes } = (await api(owner, 'GET', 'notes')).body;
	const [original] = notes.filter((note) => note.title === 'Revoked halfway');
	assert.equal(original.projectName, 'Tea timer');
	const replacement = await api(owner, 'POST', `projects/${original.projectId}/devices`, { name: 'New' });
	await dialog.getByRole('button', { name: 'Connect again' }).click();
	await dialog.getByLabel('Connection code').fill(replacement.body.code);
	await dialog.getByRole('button', { name: 'Connect', exact: true }).click();
	await dialog.getByText('Sent').waitFor();
	const { note, count } = await arrived('Revoked halfway');
	assert.equal(count, 1);
	assert.equal(note.id, original.id);
	assert.equal(note.attachments.length, 2);
	assert.equal(await queued(page), 0);
	await context.close();
});

test('a different uploader on the same project cannot receive a pending note', async () => {
	const { url } = (await api(owner, 'POST', 'invites')).body;
	const other = await newPerson(browser);
	await joinWith(other, url, 'Sam');
	const projectId = JSON.parse(connections.get(otherCode)).target.projectId;
	const device = await api(other.page, 'POST', `projects/${projectId}/devices`, { name: 'Laptop' });
	const person = await visitor({}, otherCode);
	const { page, context, dialog } = person;
	await context.route(`${errata.url}/**`, (route) => route.abort());
	await write(person, 'Bound to the uploader', 'private');
	await dialog.getByText('Saved in this browser.').waitFor();
	await context.unroute(`${errata.url}/**`);
	const reconnect = async (code) => {
		await dialog.getByRole('button', { name: 'Connect again' }).click();
		await dialog.getByLabel('Connection code').fill(code);
		await dialog.getByRole('button', { name: 'Connect', exact: true }).click();
	};
	await reconnect(device.body.code);
	await dialog.getByText('Connect to the original server').waitFor();
	assert.equal(await queued(page), 1);
	const notes = (await api(owner, 'GET', 'notes?search=Bound%20to%20the%20uploader')).body.notes;
	assert.deepEqual(notes, []);
	await reconnect(otherCode);
	await dialog.getByText('Sent').waitFor();
	const { note } = await arrived('Bound to the uploader');
	assert.equal(note.author, 'Ingo');
	assert.ok(note.attachments.every((file) => file.mine && !file.shared));
	await context.close();
	await other.context.close();
});

test('a revoked device is told before anything is written', async () => {
	const { page, context, dialog } = await visitor();
	await page.keyboard.press('Alt+Shift+KeyF');
	await dialog.getByText('This browser was disconnected from Errata').waitFor();
	await screenshot(page, '51-sdk-revoked');
	await context.close();
});

test('pending notes offer to connect again once the device is revoked', async () => {
	const revokedCode = await addDevice('Egg timer', 'Laptop');
	const person = await visitor({}, revokedCode);
	const { page, context, dialog } = person;
	await context.route(`${errata.url}/**`, (route) => route.abort());
	for (const text of ['Kept from before', 'Kept as well']) {
		await write(person, text);
		await dialog.getByText('Errata retries when connected').waitFor();
		await close(dialog);
	}
	await api(owner, 'DELETE', `devices/${devices['Egg timer']}`);
	await context.unroute(`${errata.url}/**`);

	await page.keyboard.press('Alt+Shift+KeyF');
	await dialog.getByRole('button', { name: '2 pending notes' }).click();
	await dialog.getByRole('button', { name: 'Send now' }).click();
	await dialog.getByText('Connect again to send them.').waitFor();
	await dialog.getByText('This connection code is invalid or revoked').waitFor();
	assert.equal(await dialog.getByRole('button', { name: 'Send now' }).count(), 0);
	await screenshot(page, '58-sdk-revoked-pending');
	await dialog.getByRole('button', { name: 'Connect again' }).click();
	await dialog.getByLabel('Connection code').fill(otherCode);
	await dialog.getByRole('button', { name: 'Connect', exact: true }).click();
	await dialog.getByText('Goes to Coffee timer').waitFor();
	await dialog.getByRole('button', { name: '2 pending notes' }).click();
	await dialog.getByRole('button', { name: 'Connect again' }).waitFor();
	await dialog.getByText(`Egg timer · ${errata.url}`).first().waitFor();
	assert.equal(await dialog.getByRole('button', { name: 'Send now' }).count(), 0);
	assert.equal(await queued(page), 2);
	const { notes } = (await api(owner, 'GET', 'notes')).body;
	assert.ok(!notes.some((note) => note.title.startsWith('Kept')));
	await context.close();
});

test('an image pasted into the note is attached', async () => {
	const { page, context, dialog } = await visitor({}, otherCode);
	await page.keyboard.press('Alt+Shift+KeyF');
	await dialog.getByRole('textbox', { name: 'Note' }).fill('Pasted a picture');
	await pasteImage(page);
	await dialog.getByRole('button', { name: 'Remove image.png' }).waitFor();
	await dialog.getByRole('button', { name: 'Send note' }).click();
	const { note } = await arrived('Pasted a picture');
	assert.deepEqual(note.attachments.map(({ name, type }) => [name, type]).at(-1), ['image.png', 'image/png']);
	assert.equal(note.attachments.length, 2);
	await context.close();
});

test('a draft survives closing the form', async () => {
	const { page, context, dialog } = await visitor({}, otherCode);
	await page.keyboard.press('Alt+Shift+KeyF');
	await dialog.getByRole('textbox', { name: 'Note' }).fill('Half a thought');
	await page.keyboard.press('Escape');
	await dialog.waitFor({ state: 'detached' });
	await page.reload();
	await page.keyboard.press('Alt+Shift+KeyF');
	assert.equal(await dialog.getByRole('textbox', { name: 'Note' }).inputValue(), 'Half a thought');
	await context.close();
});

test('the form shrinks away, and only when it is meant to', async () => {
	const { page, context, problems, dialog } = await visitor();
	const note = dialog.getByRole('textbox', { name: 'Note' });
	await page.keyboard.press('Alt+Shift+KeyF');
	await note.waitFor();
	await dialog.evaluate(({ shadowRoot }) => {
		window.animated = [];
		shadowRoot.addEventListener('animationstart', ({ target, animationName }) => {
			if (target.matches('dialog')) window.animated.push(animationName.replace(/^svelte-\w+-/, ''));
		});
	});
	// Browsers send this when the file picker is closed without choosing anything.
	await dialog.locator('input[type=file]').dispatchEvent('cancel', { bubbles: true });
	assert.equal(await dialog.locator('dialog.closing').count(), 0);
	await note.fill('Still here');
	await page.keyboard.press('Escape');
	await dialog.waitFor({ state: 'detached' });
	assert.ok((await page.evaluate(() => window.animated)).includes('shrink'));

	// The second Escape makes the browser close the form before the animation is over.
	await page.keyboard.press('Alt+Shift+KeyF');
	assert.equal(await note.inputValue(), 'Still here');
	await Promise.all([page.keyboard.press('Escape'), page.keyboard.press('Escape')]);
	await dialog.waitFor({ state: 'detached' });
	await page.waitForTimeout(400);
	assert.deepEqual(problems, []);

	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.keyboard.press('Alt+Shift+KeyF');
	await note.waitFor();
	const running = await dialog.evaluate(
		({ shadowRoot }) =>
			shadowRoot.querySelector('dialog').getAnimations({ subtree: true }).length
	);
	assert.equal(running, 0, 'nothing moves for people who asked for that');
	await page.keyboard.press('Escape');
	await dialog.waitFor({ state: 'detached' });
	assert.deepEqual(problems, []);
	await context.close();
});

test('enabling Errata leaves the console alone', async () => {
	const { page, context } = await visitor({}, otherCode);
	const wrapped = () => page.evaluate(() => !/native code/.test(console.log.toString()));
	assert.equal(await wrapped(), false, 'on after loading');
	await page.getByLabel('Errata').uncheck();
	assert.equal(await wrapped(), false);
	await page.keyboard.press('Alt+Shift+KeyF');
	assert.equal(await page.locator('errata-dialog').count(), 0, 'open() does nothing');
	await page.getByLabel('Errata').check();
	assert.equal(await wrapped(), false, 'on again without a reload');
	await context.close();
});

test('the form fits a phone', async () => {
	const phone = { viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true };
	const { page, context, dialog } = await visitor(phone, otherCode);
	await page.locator('#report').click();
	await dialog.getByRole('button', { name: 'Remove tea.json' }).waitFor();
	await dialog.getByText('Goes to Coffee timer').waitFor();
	const { width, send } = await dialog.evaluate((element) => {
		const box = element.shadowRoot.querySelector('dialog');
		return {
			width: box.scrollWidth - box.clientWidth,
			// Unlike its bounding box, this is right even while the form is still growing.
			send: element.shadowRoot.querySelector('footer .primary').offsetHeight
		};
	});
	assert.equal(width, 0, 'nothing sticks out sideways');
	assert.ok(send >= 44, 'buttons are big enough to tap');
	await screenshot(page, '52-sdk-phone');
	await page.emulateMedia({ colorScheme: 'dark' });
	await dialog.getByRole('button', { name: 'Change' }).click();
	await screenshot(page, '53-sdk-connect-phone-dark');
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await screenshot(page, '54-sdk-phone-dark');
	await context.close();
});
