# Add Errata to a web app

Works with any framework, or none. Everything below is meant to be copied, by you or by a coding agent.

## 1. Install

It installs straight from git and builds itself, so there is no registry involved.

```sh
npm install github:ingoau/errata
```

Package managers block parts of that by default. If yours refuses:

- **npm 12 and newer**: put `allow-git=root` in the app's `.npmrc`, then run it again.
- **pnpm**: run `pnpm add github:ingoau/errata` once. The error shows a line for `allowBuilds`. Copy it into `pnpm-workspace.yaml`, then run it again. The line contains the commit, so updating needs a new one.
- **Bun**: add `"trustedDependencies": ["errata-sdk"]` to `package.json`, then run `bun add github:ingoau/errata`.

The package is called `errata-sdk`. The commit is pinned in your lockfile. Run the install command again to update.

While the repository is private, every machine that installs the app needs access to it, including CI and hosting. npm writes an SSH address into the lockfile, so give those a deploy key.

## 2. Add it to the app

Create `src/errata.js`. This loads nothing at all while Errata is off.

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

Call `startErrata()` once in the browser, as early as you can, since logs are captured from then on.

Then put a switch in the app's developer settings, and a button for phones, which have no keyboard:

```jsx
<label>
	<input type="checkbox" defaultChecked={isErrataOn()} onChange={(e) => setErrataOn(e.target.checked)} />
	Errata
</label>
<button onClick={writeNote}>Write a note</button>
```

The switch is remembered in this browser only. Ship it in production builds as well: it does nothing for anyone who has not turned it on and pasted a code.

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

Only if the app sends a `Content-Security-Policy` or a `Permissions-Policy`:

```
Content-Security-Policy: connect-src https://errata.example.com; img-src blob: data:; style-src 'unsafe-inline'
Permissions-Policy: display-capture=(self)
```

Add these to what you already have. No script is ever loaded from the Errata server.

## 5. Try it

1. In the Errata dashboard, open or create the app's project, press **Add device**, and copy the code.
2. In the app, turn on the switch and press Alt+Shift+F (Option+Shift+F).
3. Pick the tab in the browser's prompt for a real screenshot, or cancel for one that is redrawn from the page.
4. Paste the code, write a note, send it.

## The whole API

| | |
| --- | --- |
| `configure({ version, commit })` | Call once at startup |
| `setEnabled(on)`, `isEnabled()` | The switch. Takes effect immediately, without a reload |
| `open({ data, logs, screen })` | Takes a screenshot and opens the form. Does nothing while off. `screen` defaults to the URL |
| `isConnected()`, `disconnect()` | Whether a code has been pasted, and forgetting it |

What it does while on: keeps the last 1000 console lines, uncaught errors and unhandled rejections in memory, as text. While off, it wraps nothing.

A note is saved in the browser before it is sent. If sending fails it is tried again later, also after a reload, for as long as Errata stays on. Until then the form says how many notes are pending, and lists them.
