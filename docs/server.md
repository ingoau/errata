# Running the server

All settings live in `errata.toml`. See [`server/errata.example.toml`](../server/errata.example.toml) for every option. Restart the server after editing.

## HTTPS

Put a reverse proxy in front and set `url` to the public address. With Caddy:

```
errata.example.com {
	reverse_proxy localhost:3000
}
```

If your proxy limits upload sizes, raise it to at least `max_attachment_mb` (500 by default). In nginx, set `client_max_body_size 500m;`.

## Passkeys

This is the default mode. Whoever opens the one-time setup link from the startup logs becomes the owner. The owner can invite and remove people on the People page, and transfer ownership.

If the owner loses their passkey, generate a recovery link:

```sh
docker compose exec errata errata owner-link
```

## Single sign-on

With `mode = "oidc"`, your identity provider controls access and there is no owner. Anyone in `admin_group` has admin permissions over projects and notes.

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

Configure the client in your identity provider:

- Redirect URL: `https://errata.example.com/api/auth/callback/oidc`
- Confidential client using `client_secret_post`
- Scopes: `openid profile email offline_access`, with groups in a `groups` claim (or set `groups_claim`)
- Refresh tokens enabled

Every `recheck_minutes` (15 by default), Errata uses each user's refresh token to verify they still have access. If the provider rejects it, Errata signs them out and suspends their tokens and connected agents until they sign in again. Without refresh tokens, users must sign in again after 24 hours.

Switching auth modes later does not migrate existing accounts.

## Backups

The `data` volume holds the database, attachments and session signing secret. To make a consistent backup:

```sh
docker compose stop errata
docker run --rm -v errata_data:/data -v "$PWD:/backup" alpine tar czf /backup/errata.tar.gz -C /data .
docker compose start errata
```

Replace `errata_data` with the volume name from `docker volume ls`.

## Updating

```sh
git pull && docker compose up -d --build
```

## Prebuilt image

Every git tag publishes `ghcr.io/ingoau/errata` with the same tag, for x86-64. To use it instead of building your own, replace the entire `build` block in `compose.yaml`, including `context` and `dockerfile`, with this line at the same indentation as `build`.

```yaml
image: ghcr.io/ingoau/errata:latest
```

Then update with `docker compose pull && docker compose up -d`.

## Scripts

The REST API is at `/api/v1`. Create an API token on the Settings page, scoped to all or selected projects, with read-only or read-and-write access.

```sh
curl -H "Authorization: Bearer eu_..." "https://errata.example.com/api/v1/notes?status=open"
```

## Attachments

This version expects a fresh data directory. It does not migrate databases from the previous schema. Reconnect both SDKs after upgrading.

Declare files in the `attachments` array when posting a note or comment. Each entry has a client-generated UUID `id`, `name`, byte `size`, optional MIME `type` and optional boolean `shared` (default `false`). Upload the raw bytes with `PUT /api/v1/attachments/{id}`. Repeating a completed PUT leaves the contents untouched.

The uploader can `PATCH` the same URL with `application/json` and `{"shared":true}` or `{"shared":false}`. To replace an uploaded text file, send the new UTF-8 bytes with `PATCH` and `Content-Type: text/plain`. Cross-origin clients can send `application/octet-stream` instead. Use the download's `ETag` as `If-Match` to reject stale edits. MCP clients can pass the `version` returned by `get_attachment`. No revision history is kept. Errata checks the uploaded bytes for valid UTF-8 and binary control characters and reports `isText` in the note response.

Visibility applies to file metadata, counts and downloads, including files on comments. Device tokens only submit. User tokens respect their project and write scopes. MCP clients use `get_attachment` for authenticated, paged reads, `replace_attachment_text` for edits and `set_attachment_sharing` for sharing. Only the uploader or an agent acting as that uploader can edit or change sharing.
