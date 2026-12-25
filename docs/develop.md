# Work on Errata

| Folder | What is in it |
| --- | --- |
| [`server/`](../server) | The server, dashboard and MCP server: SvelteKit and SQLite |
| [`sdk/web/`](../sdk/web) | The web SDK. Its `package.json` is the one at the root, so that npm can install it straight from git |
| [`sdk/android/`](../sdk/android) | The Android SDK, and an example app in `example/` |
| [`examples/web/`](../examples/web) | A small web app that uses the SDK |
| [`e2e/`](../e2e) | Tests of the whole thing in a real browser |

## Run it

You need Node 24 or newer.

```sh
npm install                          # also builds the web SDK into dist/
cd server && npm install
cp errata.example.toml errata.toml   # set url = "http://localhost:5173"
npm run dev -- --port 5173           # prints the link that makes you the owner
```

For the example web app, run `npx vite examples/web --port 5174` from the root.

## Test it

```sh
npm test && npm run build
(cd server && npm run check && npm run build)
(cd e2e && npm install && npm test)  # set CHROMIUM if Chrome is not installed
(cd sdk/android && ./gradlew :errata:testDebugUnitTest :errata:lintDebug)
```

The end-to-end tests leave pictures of every page in `e2e/screenshots`.
