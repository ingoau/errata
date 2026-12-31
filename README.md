<img src="assets/icon.svg" width="64" height="64" alt="">

# Errata

> **errata** /ɛˈrɑːtə/ *noun, plural of* erratum
>
> A list of mistakes found in a book after it was printed, with their corrections.

A self-hosted inbox for developer notes about your apps. Open Errata inside an app, jot down a bug or idea, and send it to your server with files, app version, commit, device and screen details. Work through the list yourself or with an MCP agent.

## Run the server

Requires Docker and an HTTPS address (or localhost).

```sh
git clone https://github.com/ingoau/errata && cd errata/server
cp errata.example.toml errata.toml   # set url
docker compose up -d --build         # listens on port 3000
docker compose logs errata           # prints the owner setup link
```

See [docs/server.md](docs/server.md) for HTTPS, single sign-on, backups and account recovery.

## Add it to an app

Create a project in the dashboard, then give this prompt to a coding agent:

> Add Errata to this app. Clone https://github.com/ingoau/errata to a temporary folder and follow `docs/web.md`. Put the switch in our developer settings, and create them if there are none.

Or follow [docs/web.md](docs/web.md) or [docs/android.md](docs/android.md) yourself. Then click **Add device** in the project and paste the connection code in the app.

## Add Errata to Errata

To keep notes about the dashboard itself, turn on **Enable Errata in this browser** under **Settings → Developer settings**. Choose **Note about Errata** in the account menu or press **Alt+Shift+F** (**Option+Shift+F** on Mac). The first time, paste an **Add device** code from the project where you want those notes to land.

## Attach files

Pick files in the form or offer them from app code. Each file starts private to the person who submits it. **Share with project** lets everyone who can read the note see that file. You can change sharing later. MCP agents have the same access as the person who authorised them.

Open a text attachment in the dashboard to search it, wrap lines or choose syntax highlighting. Files above 8 MiB start with a 256 KiB preview. Choose **Load full text** to search the whole file or edit it as the uploader. Saving replaces the contents permanently.

## Connect an agent

```sh
claude mcp add --transport http errata https://errata.example.com/mcp
```

Run `/mcp`, select Errata and authenticate. Other MCP clients use the same URL. Then:

> Go through the open bugs for Tea timer in Errata. For each one: mark it in progress, fix it, comment with what you changed, and mark it done.

## Develop

See [docs/develop.md](docs/develop.md) for the repository layout, local setup and tests.
