# Developing Errata

| Folder | Contents |
| --- | --- |
| [`server/`](../server) | Server, dashboard and MCP server (SvelteKit and SQLite) |
| [`sdk/web/`](../sdk/web) | Web SDK (uses the root `package.json` so npm can install directly from git) |
| [`sdk/android/`](../sdk/android) | Android SDK and example app (`example/`) |
| [`examples/web/`](../examples/web) | Example web app using the SDK |
| [`e2e/`](../e2e) | Browser end-to-end tests |

## Run locally

Requires Node 24 or newer.

```sh
npm install                          # also builds the web SDK into dist/
cd server && npm install
cp errata.example.toml errata.toml   # set url = "http://localhost:5173"
npm run dev -- --port 5173           # prints the owner setup link
```

To run the example web app, run `npx vite examples/web --port 5174` from the repository root.

The dashboard uses the same built web SDK as the example. After editing `sdk/web/`, run `npm run build` at the repository root to update `dist/`. To build the server image directly, run `docker build -f server/Dockerfile .` from the root. Release builds pass `VITE_GIT_COMMIT` as a build argument so dashboard notes include the commit.

## Run tests

```sh
npm test && npm run build
(cd server && npm run check && npm run build)
(cd e2e && npm install && npm test)  # set CHROMIUM if Chrome is not installed
(cd sdk/android && ./gradlew :errata:testDebugUnitTest :errata:lintDebug)
```

End-to-end tests save screenshots of every page to `e2e/screenshots`.
