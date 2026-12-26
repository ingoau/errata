import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

export const root = fileURLToPath(new URL('..', import.meta.url));
const shots = join(root, 'e2e/screenshots');

async function freePort() {
	const server = createServer().listen(0);
	await once(server, 'listening');
	const { port } = server.address();
	server.close();
	return port;
}

/** Starts the built server with an empty data directory. */
export async function startErrata(auth = '') {
	const dir = await mkdtemp(join(tmpdir(), 'errata-'));
	const port = await freePort();
	const url = `http://localhost:${port}`;
	const env = { ...process.env, ERRATA_CONFIG: join(dir, 'errata.toml') };
	await writeFile(env.ERRATA_CONFIG, `url = "${url}"\nport = ${port}\n${auth}`);

	const command = [join(root, 'server/build/errata.js')];
	const child = spawn(process.execPath, [...command, 'serve'], { env });
	let log = '';
	for (const stream of [child.stdout, child.stderr]) {
		stream.on('data', (chunk) => (log += chunk));
	}
	const deadline = Date.now() + 60_000;
	while (!log.includes('Errata is running')) {
		if (child.exitCode !== null || Date.now() > deadline) throw new Error(`No start:\n${log}`);
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	return {
		url,
		dir,
		log: () => log,
		async cli(...args) {
			const run = spawn(process.execPath, [...command, ...args], { env });
			let output = '';
			run.stdout.on('data', (chunk) => (output += chunk));
			run.stderr.on('data', (chunk) => (output += chunk));
			await once(run, 'close');
			return output;
		},
		async stop() {
			child.kill();
			if (child.exitCode === null) await once(child, 'exit');
			await rm(dir, { recursive: true, force: true });
		}
	};
}

/** Serves the repository, standing in for wherever the example app is hosted. */
export async function startExample() {
	const types = { '.html': 'text/html', '.js': 'text/javascript', '.map': 'application/json' };
	const server = createServer(async (request, response) => {
		const path = normalize(new URL(request.url, 'http://x').pathname);
		try {
			const body = await readFile(join(root, path));
			response.setHeader('content-type', types[extname(path)] ?? 'application/octet-stream');
			response.end(body);
		} catch {
			response.writeHead(404).end();
		}
	}).listen(0);
	await once(server, 'listening');
	return {
		url: `http://localhost:${server.address().port}/examples/web/index.html`,
		stop: () => server.close()
	};
}

export async function launch(args = []) {
	const executablePath =
		process.env.CHROMIUM ??
		['/usr/bin/google-chrome', '/usr/bin/chromium'].find((path) => existsSync(path));
	return chromium.launch({ executablePath, args });
}

/** A browser profile with its own software passkey. */
export async function newPerson(browser, options = {}) {
	const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
	const page = await context.newPage();
	const problems = [];
	page.on('pageerror', (error) => problems.push(error.message));
	const cdp = await context.newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', {
		options: {
			protocol: 'ctap2',
			transport: 'internal',
			hasResidentKey: true,
			hasUserVerification: true,
			isUserVerified: true
		}
	});
	return { context, page, problems };
}

export async function screenshot(page, name) {
	await mkdir(shots, { recursive: true });
	// Skips to the end of animations, so that nothing is pictured halfway open.
	await page.screenshot({ path: join(shots, `${name}.png`), animations: 'disabled' });
}

/** Claims the server and returns the signed-in owner. */
export async function claim(errata, browser, name = 'Ingo') {
	const person = await newPerson(browser);
	await joinWith(person, errata.log().match(/http\S+\/join\/\S+/)[0], name);
	return person;
}

/** Copies a picture the way "Copy image" does, then pastes it wherever the cursor is. */
export async function pasteImage(page) {
	await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.evaluate(async () => {
		const canvas = Object.assign(document.createElement('canvas'), { width: 40, height: 30 });
		canvas.getContext('2d').fillRect(5, 5, 20, 20);
		const png = await new Promise((resolve) => canvas.toBlob(resolve));
		await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
	});
	await page.keyboard.press('ControlOrMeta+V');
}

export async function joinWith({ page }, link, name) {
	await page.goto(link);
	if (name) await page.getByLabel('Your name').fill(name);
	await page.getByRole('button', { name: 'Create passkey' }).click();
	await page.waitForURL('**/notes');
}

/** Calls the REST API as whoever is signed in on this page. */
export async function api(page, method, path, body) {
	return page.evaluate(
		async ([method, path, body]) => {
			const response = await fetch(`/api/v1/${path}`, {
				method,
				headers: { accept: 'application/json', 'content-type': 'application/json' },
				body: body && JSON.stringify(body)
			});
			return { status: response.status, body: await response.json().catch(() => null) };
		},
		[method, path, body]
	);
}

/** Calls the REST API with a device or user token, from outside a browser. */
export async function call(errata, token, method, path, body) {
	const response = await fetch(`${errata.url}/api/v1/${path}`, {
		method,
		headers: {
			...(token && { authorization: `Bearer ${token}` }),
			...(body && { 'content-type': 'application/json' })
		},
		body: body && JSON.stringify(body)
	});
	return { status: response.status, body: await response.json().catch(() => null) };
}
