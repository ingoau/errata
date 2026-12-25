<img src="assets/icon.svg" width="64" height="64" alt="">

# Errata

> **errata** /ɛˈrɑːtə/ *noun, plural of* erratum
>
> A list of mistakes found in a book after it was printed, with their corrections.

A self-hosted inbox for the notes you make about your own apps. Open Errata inside an app, write down the bug or idea, and it lands on your server with a screenshot, logs, version and device. Later you, or an agent over MCP, work through the list.

## Run the server

You need Docker, and an address with HTTPS (or localhost).

```sh
git clone https://github.com/ingoau/errata && cd errata/server
cp errata.example.toml errata.toml   # then set url
docker compose up -d --build         # listens on port 3000
docker compose logs errata           # shows the link that makes you the owner
```

More in [docs/server.md](docs/server.md): HTTPS, single sign-on, backups, getting locked out.

## Add it to an app

Create a project in the dashboard, then give this to a coding agent:

> Add Errata to this app. Clone https://github.com/ingoau/errata to a temporary folder and follow `docs/web.md`. Put the switch in our developer settings, and create them if there are none.

Or follow [docs/web.md](docs/web.md) or [docs/android.md](docs/android.md) yourself. Then press **Add device** in the project, and scan or paste the code in the app.

## Connect an agent

```sh
claude mcp add --transport http errata https://errata.example.com/mcp
```

Run `/mcp`, choose Errata and authenticate. Other MCP clients only need the same address. Then:

> Go through the open bugs for Tea timer in Errata. For each one: mark it in progress, fix it, comment with what you changed, and mark it done.

## Develop

[docs/develop.md](docs/develop.md) covers the layout of this repository, running it locally and the tests.
