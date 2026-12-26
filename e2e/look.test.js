import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { api, call, claim, launch, screenshot, startErrata } from './helpers.js';

/** Takes a picture of every page, light and dark, wide and narrow. See e2e/screenshots. */

let errata, browser, owner, project;

before(async () => {
	[errata, browser] = await Promise.all([startErrata(), launch()]);
	owner = (await claim(errata, browser)).page;
	const token = (
		await api(owner, 'POST', 'tokens', { name: 'Release script', projects: null, canWrite: true })
	).body.token;
	const ids = {};
	for (const name of ['Tea timer', 'Bird log', 'Pantry']) {
		ids[name] = (await api(owner, 'POST', 'projects', { name })).body.project.id;
	}
	project = ids['Tea timer'];
	for (const name of ['Pixel 8', 'Work laptop']) {
		await api(owner, 'POST', `projects/${project}/devices`, { name });
	}
	const now = Date.now();
	const picture = await owner.screenshot();
	const notes = [
		['Pantry', 'idea', 'Sort by what runs out first', 'done'],
		['Bird log', 'bug', 'Photos from the camera are rotated on the map and in the exported file', 'open'],
		['Tea timer', 'other', 'Check what the notification sounds like on the tablet', 'open'],
		['Tea timer', 'idea', 'Remember the last tea I made', 'in_progress'],
		['Tea timer', 'bug', 'The timer jumps when I switch tabs', 'open']
	];
	for (const [index, [where, kind, title, status]] of notes.entries()) {
		const attachment = { id: randomUUID(), kind: 'screenshot', name: 's.png', type: 'image/png' };
		const at = now - (notes.length - index) * 47 * 60_000;
		const { body } = await call(errata, token, 'POST', 'notes', {
			id: randomUUID(),
			projectId: ids[where],
			kind,
			body: `${title}\n\nStart it, look at another tab for a minute, come back.`,
			createdAt: at,
			context: {
				appVersion: '1.4.2',
				commit: '3f9c2ab',
				screen: 'https://tea.example.com/timer',
				// Clients choose these labels, so one may be the same as ours.
				device: { Browser: 'Chrome 143 on macOS', Screen: '1280 × 800 at 2x' }
			},
			data: { secondsLeft: 180, running: true },
			logs: [
				{ time: at - 9000, level: 'info', message: 'Timer started', source: 'sdk' },
				{ time: at - 7000, level: 'warn', message: 'Kettle temperature is missing', source: 'sdk' },
				{ time: at - 6000, level: 'info', message: 'Brew log: sencha', source: 'app' },
				{ time: at - 5000, level: 'error', message: 'Uncaught TypeError: null.pour', source: 'sdk' }
			],
			attachments: index % 2 ? [] : [{ ...attachment, size: picture.length }]
		});
		if (!(index % 2)) {
			await fetch(`${errata.url}/api/v1/attachments/${attachment.id}`, {
				method: 'PUT',
				headers: { authorization: `Bearer ${token}` },
				body: picture
			});
		}
		const id = body.id ?? body.note.id;
		if (status !== 'open') await api(owner, 'PATCH', `notes/${id}`, { status });
	}
	await api(owner, 'POST', `notes/5/comments`, { id: randomUUID(), body: 'Only when it is hidden.' });
	await api(owner, 'PATCH', `notes/5`, { status: 'in_progress' });
	await api(owner, 'PATCH', `notes/5`, { status: 'open' });
});

after(async () => {
	await browser?.close();
	await errata?.stop();
});

const pages = () => ({
	notes: '/notes',
	note: '/notes/5',
	projects: '/projects',
	project: `/projects/${project}`,
	settings: '/settings',
	people: '/people'
});

for (const colorScheme of ['light', 'dark']) {
	for (const [size, width, height] of [['wide', 1280, 800], ['phone', 390, 844]]) {
		test(`every page in ${colorScheme}, ${size}`, async () => {
			await owner.emulateMedia({ colorScheme });
			await owner.setViewportSize({ width, height });
			for (const [name, path] of Object.entries(pages())) {
				await owner.goto(errata.url + path);
				await owner.waitForLoadState('networkidle');
				await screenshot(owner, `look-${name}-${size}-${colorScheme}`);
				const { overflow, background } = await owner.evaluate(() => ({
					overflow: document.documentElement.scrollWidth - innerWidth,
					background: getComputedStyle(document.documentElement).backgroundColor
				}));
				assert.equal(overflow, 0, `${name} sticks out sideways`);
				assert.equal(background === 'rgb(255, 255, 255)', colorScheme === 'light');
			}
		});
	}
}

test('getting around with the keyboard', async () => {
	await owner.setViewportSize({ width: 1280, height: 800 });
	await owner.goto(`${errata.url}/notes`);
	const heading = (name) => owner.getByRole('heading', { level: 1, name }).waitFor();
	const press = (key) => owner.keyboard.press(key);
	const list = owner.getByRole('region', { name: 'Notes' });
	await list.getByRole('link', { name: /timer jumps/ }).waitFor();

	await press('j');
	await heading(/timer jumps/);
	await press('j');
	await heading(/notification sounds/);
	await press('j');
	await heading(/Photos from the camera/);
	await press('j'); // Already at the end.
	await press('k');
	await heading(/notification sounds/);

	await press('Enter');
	await owner.keyboard.type('It is just as quiet: jk123');
	await press('Control+Enter');
	await owner.locator('main').getByText('It is just as quiet: jk123').last().waitFor();
	await press('Escape');

	// Done takes it out of the list, and J carries on with the one that was after it.
	await press('3');
	await owner.getByText('marked this done').waitFor();
	await list.getByRole('link', { name: /notification sounds/ }).waitFor({ state: 'detached' });
	await press('j');
	await heading(/Photos from the camera/);

	await press('/');
	await owner.keyboard.type('jumps');
	await list.getByRole('link', { name: /Photos/ }).waitFor({ state: 'detached' });
	assert.equal(await owner.getByRole('searchbox').inputValue(), 'jumps');
	await press('Escape');
	await press('j');
	await heading(/timer jumps/);
	await press('Escape');
	await owner.getByText('Select a note to read it').waitFor();

	await press('n');
	await owner.getByRole('dialog', { name: 'New note' }).waitFor();
	await owner.keyboard.type('Louder on tablets');
	assert.equal(await owner.getByLabel('Note', { exact: true }).inputValue(), 'Louder on tablets');
	await screenshot(owner, 'look-new-note');
	await press('Escape');
	await owner.getByRole('dialog').waitFor({ state: 'detached' });
	await press('?');
	await owner.getByRole('dialog', { name: 'Keyboard shortcuts' }).waitFor();
	await screenshot(owner, 'look-shortcuts');
});

test('menus and dialogs grow into place and shrink away', async () => {
	/** Which animations have run since the last time this was asked, by the role of what moved. */
	const animated = () => owner.evaluate(() => window.animated.splice(0));
	const watch = () =>
		owner.evaluate(() => {
			window.animated = [];
			// Not with animation events: on a slow machine something may be gone before they are sent.
			new MutationObserver((changes) => {
				const changed = changes.flatMap(({ target, addedNodes }) => [
					target,
					...[...addedNodes].flatMap((node) => [...(node.querySelectorAll?.('[role]') ?? []), node])
				]);
				for (const element of new Set(changed)) {
					const role = element.role;
					if (!/^(listbox|menu|dialog|alertdialog)$/.test(role) || !element.isConnected) continue;
					for (const { animationName, effect } of element.getAnimations()) {
						const entry = `${role} ${animationName}`;
						const scales = effect.getKeyframes().some(({ scale }) => scale && scale !== 'none');
						if (scales && window.animated.at(-1) !== entry) window.animated.push(entry);
					}
				}
			}).observe(document.body, { attributeFilter: ['data-state'], childList: true, subtree: true });
		});
	const gone = (role) => owner.getByRole(role).waitFor({ state: 'detached' });

	await owner.goto(`${errata.url}/notes/5`);
	await owner.waitForLoadState('networkidle');
	await watch();
	await owner.getByLabel(/^Kind: /).click();
	await owner.getByRole('option', { name: 'All kinds' }).click();
	await gone('listbox');
	assert.deepEqual(await animated(), ['listbox grow', 'listbox shrink']);

	await owner.getByRole('button', { name: 'More actions' }).click();
	await screenshot(owner, 'look-menu');
	await owner.getByRole('menuitem', { name: 'Delete note' }).click();
	await gone('menu');
	const confirm = owner.getByRole('alertdialog', { name: 'Delete note #5?' });
	// The menu is gone later than the dialog opens, and must not take the focus back with it.
	assert.ok(await confirm.evaluate((dialog) => dialog.contains(document.activeElement)));
	await screenshot(owner, 'look-confirm');
	await owner.keyboard.press('Escape');
	await gone('alertdialog');
	assert.deepEqual([...new Set(await animated())].sort(), [
		'alertdialog grow',
		'alertdialog shrink',
		'menu grow',
		'menu shrink'
	]);

	await owner.getByRole('button', { name: 'View s.png' }).click();
	await screenshot(owner, 'look-lightbox');
	await owner.keyboard.press('Escape');
	await gone('dialog');

	await owner.goto(`${errata.url}/settings`);
	await owner.waitForLoadState('networkidle');
	// Straight to a page without any dropdowns, which menus once got their looks from.
	await owner.getByRole('button', { name: 'Your account' }).click();
	const { background, paper } = await owner.getByRole('menu').evaluate((menu) => ({
		background: getComputedStyle(menu).backgroundColor,
		paper: getComputedStyle(document.documentElement).backgroundColor
	}));
	assert.equal(background, paper);
	await owner.keyboard.press('Escape');
	await gone('menu');

	await owner.getByRole('button', { name: 'Delete Release script' }).click();
	await owner.getByRole('alertdialog', { name: 'Delete Release script?' }).evaluate((dialog) => {
		window.texts = [];
		new MutationObserver(() => window.texts.push(dialog.innerText)).observe(dialog, {
			characterData: true,
			childList: true,
			subtree: true
		});
	});
	await owner.getByRole('button', { name: 'Cancel' }).click();
	await gone('alertdialog');
	assert.deepEqual(await owner.evaluate(() => window.texts), [], 'the question stays as it was');

	await owner.emulateMedia({ reducedMotion: 'reduce' });
	await watch();
	await owner.getByRole('button', { name: 'New token' }).click();
	await owner.getByRole('dialog', { name: 'New API token' }).waitFor();
	await owner.keyboard.type('Nightly');
	assert.equal(await owner.getByLabel('Name').inputValue(), 'Nightly');
	await owner.keyboard.press('Escape');
	await gone('dialog');
	assert.deepEqual(await animated(), [], 'nothing moves for people who asked for that');
	await owner.emulateMedia({ reducedMotion: null });
});

test('pressing a confirmation twice does it once', async () => {
	const { body } = await api(owner, 'POST', `projects/${project}/devices`, { name: 'Old phone' });
	await owner.goto(`${errata.url}/projects/${project}`);
	await owner.waitForLoadState('networkidle');
	const requests = [];
	owner.on('request', (request) => request.method() === 'DELETE' && requests.push(request.url()));
	await owner.getByRole('button', { name: 'Revoke Old phone' }).click();
	const texts = await owner.getByRole('alertdialog').evaluate(async (dialog) => {
		const button = [...dialog.querySelectorAll('button')].at(-1);
		button.click();
		const texts = [];
		// The button comes back to life while the dialog is still on its way out.
		while (dialog.isConnected) {
			await new Promise(requestAnimationFrame);
			button.click();
			await new Promise(requestAnimationFrame);
			texts.push(dialog.querySelector('[role=alert]')?.textContent ?? '');
		}
		return texts;
	});
	assert.deepEqual([...new Set(texts)], ['']);
	assert.equal(requests.length, 1);
	assert.match(requests[0], new RegExp(body.device.id));

	// Whatever was deleted stays in place until the dialog is gone, and only then makes way.
	await owner.goto(`${errata.url}/notes/1?status=all`);
	await owner.waitForLoadState('networkidle');
	await owner.getByRole('button', { name: 'More actions' }).click();
	await owner.getByRole('menuitem', { name: 'Delete note' }).click();
	await owner.getByRole('button', { name: 'Delete note' }).click();
	await owner.getByText('Select a note to read it').waitFor();
	assert.equal(new URL(owner.url()).search, '?status=all');
	await owner.getByRole('link', { name: /Sort by what runs out/ }).waitFor({ state: 'detached' });
});

test('codes to copy fit their dialog', async () => {
	const dialog = owner.getByRole('dialog');
	const create = async (path, open, field, submit) => {
		await owner.goto(errata.url + path);
		await owner.waitForLoadState('networkidle');
		await owner.getByRole('button', { name: open }).click();
		await dialog.getByLabel(field).fill('Tablet');
		await dialog.getByRole('button', { name: submit }).click();
		await dialog.getByRole('button', { name: 'Done' }).waitFor();
	};
	for (const [size, width, height] of [['wide', 1280, 800], ['phone', 390, 844]]) {
		await owner.setViewportSize({ width, height });
		await create(`/projects/${project}`, 'Add device', 'Device name', 'Add device');
		await screenshot(owner, `look-device-${size}`);
		assert.equal(await dialog.evaluate((box) => box.scrollWidth - box.clientWidth), 0);
		await create('/settings', 'New token', 'Name', 'Create token');
		await screenshot(owner, `look-token-${size}`);
		assert.equal(await dialog.evaluate((box) => box.scrollWidth - box.clientWidth), 0);
	}
});
