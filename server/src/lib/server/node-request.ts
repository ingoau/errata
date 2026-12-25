import type { IncomingMessage } from 'node:http';

/**
 * SvelteKit rejects form-encoded requests whose Origin header is not its own, before any of our
 * code runs. That is right for browsers but also hits every client that sends no Origin at all,
 * such as an MCP client asking for a token or `curl -X DELETE`. Those cannot be cross-site
 * requests: browsers always send Origin with them. The token endpoints ignore cookies, so any
 * origin may use them.
 */
export function relaxOrigin(request: IncomingMessage, origin: string) {
	const isTokenEndpoint = /^\/api\/auth\/oauth2\/(token|revoke)(\?|$)/.test(request.url ?? '');
	if (!request.headers.origin || isTokenEndpoint) request.headers.origin = origin;
}
