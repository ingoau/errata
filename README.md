<img src="assets/icon.svg" width="64" height="64" alt="">

# Errata

A self-hosted inbox for the notes you make about your own apps.

While using something you built, you open Errata inside it, write down the bug or idea, and it arrives on your server with a screenshot, logs, version, commit and device. Later you, or an agent over MCP, go through the list.

- **Server and dashboard** in [`server/`](server): SvelteKit and SQLite in one small container
- **Web SDK** in [`sdk/web/`](sdk/web): plain functions, which cost an app nothing until you switch it on, and about 45 kB then
- **Android SDK** in [`sdk/android/`](sdk/android)
- **MCP server**, built into the server

## Run the server

You need Docker, and an address with HTTPS (passkeys only work over HTTPS, or on localhost).

```sh
git clone https://github.com/ingoau/errata && cd errata/server
cp errata.example.toml errata.toml   # then set url
docker compose up -d --build
docker compose logs errata           # shows a one-time link that makes you the owner
```

It listens on port 3000. Set `ERRATA_PORT` to use another. [docs/server.md](docs/server.md) covers HTTPS, single sign-on, backups and getting locked out.

## Add it to your apps

Create a project in the dashboard, then follow [docs/web.md](docs/web.md) or [docs/android.md](docs/android.md). Both are written to be handed to a coding agent. For example:

> Add Errata to this app. Clone https://github.com/ingoau/errata to a temporary folder and follow `docs/web.md`. Put the switch in our existing developer settings, and create them if there are none. Pass the current route and the signed-in user's id as `data`.

Then press **Add device** in the project, and scan or paste the code into the app.

## Let agents work through the notes

In Claude Code:

```sh
claude mcp add --transport http errata https://errata.example.com/mcp
```

Then run `/mcp`, choose Errata and authenticate. Any other MCP client works the same way: add the address, press authenticate, approve. What an agent does shows up as "Claude Code on behalf of you".

> Go through the open bugs for Tea timer in Errata. For each one: mark it in progress, fix it, comment with what you changed, and mark it done.

## Work on it

Node 24 or newer. The root of the repository is the web SDK, so that npm can install it straight from git. The server and the end-to-end tests have a `package.json` of their own.

```sh
npm install                                   # also builds the web SDK into dist/
cd server && npm install
cp errata.example.toml errata.toml            # set url = "http://localhost:5173"
npm run dev -- --port 5173                    # prints the link that makes you the owner
```

To try the example web app, run `npx vite examples/web --port 5174` from the root. The Android example is `sdk/android/example`.

Tests run against the built server, in a real browser:

```sh
npm test && npm run build
(cd server && npm run check && npm run build)
(cd e2e && npm install && npm test)           # set CHROMIUM if Chrome is not installed
(cd sdk/android && ./gradlew :errata:testDebugUnitTest :errata:lintDebug)
```

They leave pictures of every page in `e2e/screenshots`.
