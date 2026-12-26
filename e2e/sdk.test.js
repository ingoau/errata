import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import {
	api,
	claim,
	launch,
	newPerson,
	pasteImage,
	screenshot,
	startErrata,
	startExample
} from './helpers.js';

/** Answers for the browser's own prompt, which nothing can click in a headless browser. */
const ACCEPT = '--auto-accept-this-tab-capture';
const REJECT = '--auto-reject-this-tab-capture';

let errata, example, browser, owner, code, otherCode;

before(async () => {
	[errata, example, browser] = await Promise.all([startErrata(), startExample(), launch([ACCEPT])]);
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
async function addDevice(project, name) {
	const created = (await api(owner, 'POST', 'projects', { name: project })).body;
	const id = created.project?.id;
	const { body } = await api(owner, 'POST', `projects/${id}/devices`, { name });
	devices[project] = body.device.id;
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
		[connection]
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

/** Pressing the shortcut again does nothing until the form is gone. */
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
	assert.deepEqual(note.attachments.map(({ kind }) => kind).sort(), ['file', 'screenshot']);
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
		() => performance.getEntriesByType('resource').filter(({ name }) => /dialog|dist\/dist/.test(name)).length === 2
	);
	await page.waitForLoadState('networkidle');
	await context.setOffline(true);
	await write(person, 'Offline from the start');
	await dialog.getByText('Saved in this browser.').waitFor();
	await context.setOffline(false);
	await arrived('Offline from the start');
	await context.close();
});

test('the form opens even if the browser never delivers a picture', async () => {
	const person = await visitor();
	const { page, context, dialog } = person;
	await page.evaluate(() => (HTMLMediaElement.prototype.play = () => new Promise(() => {})));
	await write(person, 'No frames');
	await dialog.getByText('Sent').waitFor();
	const { note } = await arrived('No frames');
	assert.deepEqual(note.attachments.map(({ kind }) => kind), ['screenshot'], 'drawn instead');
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

test('after a device is revoked, its note goes out whole through the next connection', async () => {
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
	await dialog.getByText('1 pending note will be sent once you connect.').waitFor();
	await dialog.getByLabel('Connection code').fill(otherCode);
	await dialog.getByRole('button', { name: 'Connect', exact: true }).click();
	await dialog.getByText('Sent').waitFor();
	const { note } = await arrived('Revoked halfway');
	assert.equal(note.projectName ?? note.project?.name, 'Coffee timer');
	assert.equal(note.attachments.length, 2);
	assert.equal(await queued(page), 0);
	await context.close();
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
		await dialog.getByText('Errata retries automatically').waitFor();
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
	await arrived('Kept from before');
	await arrived('Kept as well');
	assert.equal(await queued(page), 0);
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

test('switching off puts the console back', async () => {
	const { page, context } = await visitor({}, otherCode);
	const wrapped = () => page.evaluate(() => !/native code/.test(console.log.toString()));
	assert.equal(await wrapped(), true, 'on after loading');
	await page.getByLabel('Errata').uncheck();
	assert.equal(await wrapped(), false);
	await page.keyboard.press('Alt+Shift+KeyF');
	assert.equal(await page.locator('errata-dialog').count(), 0, 'open() does nothing');
	await page.getByLabel('Errata').check();
	assert.equal(await wrapped(), true, 'on again without a reload');
	await context.close();
});

/** Reads the colours of a note's screenshot at some points, given as fractions of its size. */
const colours = (id, points) =>
	owner.evaluate(
		async ([id, points]) => {
			const image = await createImageBitmap(await (await fetch(`/api/v1/attachments/${id}`)).blob());
			const canvas = new OffscreenCanvas(image.width, image.height);
			const context = canvas.getContext('2d');
			context.drawImage(image, 0, 0);
			return points.map(([x, y]) => {
				const [r, g, b] = context.getImageData(x * image.width, y * image.height, 1, 1).data;
				const near = (value) => Math.round(value / 64);
				return [near(r), near(g), near(b)].join();
			});
		},
		[id, points]
	);
const BLUE = '0,0,4';
const RED = '4,0,0';
const GREEN = '0,2,0';

for (const [name, answer] of [
	['taken by the browser', ACCEPT],
	['drawn from the page after pressing Cancel', REJECT]
]) {
	test(`the screenshot shows what was on screen, ${name}`, async () => {
		const own = await launch([answer]);
		const context = await own.newContext({ viewport: { width: 800, height: 600 } });
		await context.addInitScript(
			(code) => {
				localStorage.setItem('errata.enabled', '1');
				localStorage.setItem('errata.connection', code);
				const capture = navigator.mediaDevices.getDisplayMedia;
				navigator.mediaDevices.getDisplayMedia = async function (options) {
					const stream = await capture.call(this, options);
					window.captured = true;
					return stream;
				};
			},
			otherCode
		);
		const page = await context.newPage();
		await page.goto(example.url.replace('examples/web/index.html', 'e2e/pages/scrolled.html'));
		await page.evaluate(() => scrollTo(0, 700)); // Red ends in the middle of the window.
		await page.getByRole('button', { name: 'Report' }).click();
		const dialog = page.locator('errata-dialog');
		await dialog.getByRole('textbox', { name: 'Note' }).fill(`Shot ${name}`);
		await dialog.getByRole('button', { name: 'Send note' }).click();
		await dialog.getByText('Sent').waitFor();
		assert.equal(await page.evaluate(() => window.captured === true), answer === ACCEPT);
		await own.close();

		const { note } = await arrived(`Shot ${name}`);
		const points = [[0.3, 0.04], [0.3, 0.25], [0.3, 0.75]];
		assert.deepEqual(await colours(note.attachments[0].id, points), [BLUE, RED, GREEN]);
	});
}

test('the form fits a phone', async () => {
	const phone = { viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true };
	const { page, context, dialog } = await visitor(phone, otherCode);
	// Phones have no screen capture at all, so this also covers drawing it from the page.
	await page.evaluate(() => (navigator.mediaDevices.getDisplayMedia = undefined));
	await page.locator('#report').click();
	await dialog.getByText('Include screenshot').waitFor();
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
