# Running the server

Everything is set in `errata.toml`. [`server/errata.example.toml`](../server/errata.example.toml) lists every option. Restart after changing it.

## HTTPS

Put any reverse proxy in front and set `url` to the public address. With Caddy that is all of:

```
errata.example.com {
	reverse_proxy localhost:3000
}
```

If your proxy limits upload sizes, raise that limit to `max_attachment_mb` (500 by default). For nginx that is `client_max_body_size 500m;`.

## Passkeys

This is the default. Whoever opens the one-time link from the logs first becomes the owner. The owner invites people with links from the People page, removes them, and can hand ownership over.

If the owner loses their passkey, this prints a link that adds a new one:

```sh
docker compose exec errata errata owner-link
```

## Single sign-on

With `mode = "oidc"`, your identity provider decides who gets in, and there is no owner. Anyone in `admin_group` has the owner's powers over projects and notes.

```toml
[auth]
mode = "oidc"

[auth.oidc]
name = "Authentik"
issuer = "https://id.example.com"
client_id = "errata"
client_secret = "..."
admin_group = "errata-admins"
```

Set the client up at your provider like this:

- Redirect URL: `https://errata.example.com/api/auth/callback/oidc`
- Confidential client that authenticates with `client_secret_post`
- Scopes `openid profile email offline_access`, with the person's groups in a `groups` claim (or set `groups_claim`)
- Refresh tokens allowed

Refresh tokens are how someone removed at the provider loses access here: every `recheck_minutes` (15 by default) the server uses theirs, and if that is refused, it ends their sessions and pauses their tokens and agents. Without refresh tokens, everyone has to sign in again after 24 hours.

Changing the mode later does not carry accounts over.

## Backups

The `data` volume holds everything: the database, attachments, and the secret that signs sessions. This makes a consistent copy:

```sh
docker compose stop errata
docker run --rm -v errata_data:/data -v "$PWD:/backup" alpine tar czf /backup/errata.tar.gz -C /data .
docker compose start errata
```

Replace `errata_data` with the name from `docker volume ls`.

## Updating

```sh
git pull && docker compose up -d --build
```

## Scripts

The REST API is at `/api/v1`. Create a token on the Settings page, either for everything or for some projects, and read-only or read and write.

```sh
curl -H "Authorization: Bearer eu_..." "https://errata.example.com/api/v1/notes?status=open"
```
