# Add Errata to a web app

Works with any framework, or plain JS. The snippets below can be copied directly or handed to a coding agent.

## 1. Install

Installs directly from git and builds locally, without a package registry.

```sh
npm install github:ingoau/errata
```

If your package manager blocks git dependencies or build scripts:

- **npm 12 and newer**: add `allow-git=root` to `.npmrc`, then install again.
- **pnpm**: run `pnpm add github:ingoau/errata` once. Copy the `allowBuilds` line from the error into `pnpm-workspace.yaml`, then install again. That line includes the commit hash, so updating requires replacing it.
- **Bun**: add `"trustedDependencies": ["errata-sdk"]` to `package.json`, then run `bun add github:ingoau/errata`.

The package name is `errata-sdk`. Your lockfile pins the commit; run the install command again to update.

While the repository is private, every machine that installs dependencies (including CI and hosting) needs repository access. npm writes an SSH URL to the lockfile, so configure a deploy key.

## 2. Add it to the app

Create `src/errata.js`. Nothing is loaded while Errata is switched off.

```js
let errata;

async function load() {
	if (!errata) {
		const sdk = await import('errata-sdk');
		// Leave out what your build does not know. Step 3 shows how to fill these in with Vite.
		sdk.configure({ version: __APP_VERSION__, commit: __GIT_COMMIT__ });
		errata = sdk;
	}
	return errata;
}

export const isErrataOn = () => localStorage.getItem('errata.enabled') === '1';

export const setErrataOn = async (on) => (await load()).setEnabled(on);

/** Call this directly from a click or key handler. Browsers only allow a screenshot right then. */
export function writeNote() {
	errata?.open({
		// Both are optional. Pass whatever helps to understand a bug later.
		data: { user: 'id', route: location.pathname },
		logs: [] // From your own logger: { time: Date.now(), level: 'info', message: '…' }
	});
}

export function startErrata() {
	if (isErrataOn()) load();
	addEventListener('keydown', (event) => {
		// Alt+Shift+F, or Option+Shift+F on a Mac, wherever F is on the keyboard.
		if (event.altKey && event.shiftKey && event.code === 'KeyF') {
			event.preventDefault();
			writeNote();
		}
	});
}
```

Call `startErrata()` once in the browser as early as possible so log capture starts immediately.

Add a toggle in developer settings, plus a button for phones without a keyboard:

```jsx
<label>
	<input type="checkbox" defaultChecked={isErrataOn()} onChange={(e) => setErrataOn(e.target.checked)} />
	Errata
</label>
<button onClick={writeNote}>Write a note</button>
```

The toggle is stored in this browser only. Errata is off by default until someone turns it on, so it is safe to ship in production builds (it does nothing until enabled and connected with a connection code).

## 3. Fill in the version and commit

With Vite, in `vite.config.js`:

```js
import { execSync } from 'node:child_process';
import pkg from './package.json' with { type: 'json' };

export default {
	define: {
		__APP_VERSION__: JSON.stringify(pkg.version),
		__GIT_COMMIT__: JSON.stringify(execSync('git rev-parse --short HEAD').toString().trim())
	}
};
```

## 4. Allow it in your security headers

Only needed if your app sets `Content-Security-Policy` or `Permissions-Policy`:

```
Content-Security-Policy: connect-src https://errata.example.com; img-src blob: data:; style-src 'unsafe-inline'
Permissions-Policy: display-capture=(self)
```

Merge these directives into your existing headers. No scripts are loaded from the Errata server.

## 5. Try it

1. In the Errata dashboard, open or create the project, click **Add device**, and copy the connection code.
2. In your app, turn on Errata and press Alt+Shift+F (Option+Shift+F on macOS).
3. Select the tab in the browser prompt for a real screenshot, or cancel to fall back to a DOM render.
4. Paste the connection code, write a note and send it.

## API

| | |
| --- | --- |
| `configure({ version, commit })` | Call once at startup |
| `setEnabled(on)`, `isEnabled()` | Toggle Errata on or off immediately without reloading |
| `open({ data, logs, screen })` | Capture a screenshot and open the note form. Does nothing while off. `screen` defaults to the current URL |
| `isConnected()`, `disconnect()` | Check whether a connection code is saved, or clear it |

While enabled, the SDK keeps the last 1000 console lines, uncaught errors and unhandled rejections in memory as text. While off, it does not wrap `console`.

Notes are saved in the browser before sending. Failed sends retry automatically in the background, when back online, and after a reload while Errata stays on. Pending notes appear in the form, where you can retry or delete them.

To attach files, pick them, paste them into the note or drop them on the form.
