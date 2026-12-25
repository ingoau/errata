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
				device: { Browser: 'Chrome 143 on macOS', Viewport: '1280 × 800 at 2x' }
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
