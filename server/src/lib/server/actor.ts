import { error } from '@sveltejs/kit';
import { getSession } from './auth.ts';
import { get, run } from './db.ts';
import { MAX_UNVERIFIED } from './oidc.ts';
import { hash } from './secrets.ts';

export type Role = 'owner' | 'admin' | 'member';

/** Everyone and everything that can make a request, whatever they signed in with. */
export interface Actor {
	type: 'session' | 'token' | 'mcp' | 'device';
	user: { id: string; name: string; role: Role };
	/** The OAuth client acting for the user, if this came in over MCP. */
	via: string | null;
	/** Projects this actor is limited to, or null for all of them. */
	projects: string[] | null;
	canWrite: boolean;
	device: { id: string; name: string } | null;
}

/**
 * People who may use the server right now. Everything that resolves an actor checks this.
 * verifiedAt is only set in OIDC mode.
 */
const active = `u.removedAt is null and u.suspendedAt is null
	and (u.verifiedAt is null or u.verifiedAt > unixepoch('subsec') * 1000 - ${MAX_UNVERIFIED})`;

interface UserRow {
	id: string;
	name: string;
	role: Role;
}

export function activeUser(id: string): UserRow | undefined {
	return get<UserRow>(`select u.id, u.name, u.role from user u where u.id = ? and ${active}`, id);
}

const TOUCH_EVERY = 60_000;

function fromToken(token: string): Actor | null {
	const now = Date.now();
	if (token.startsWith('ed_')) {
		const row = get<UserRow & { device_id: string; device_name: string; project_id: string }>(
			`select u.id, u.name, u.role, d.id device_id, d.name device_name, d.project_id
			 from device d join user u on u.id = d.created_by
			 where d.token_hash = ? and d.revoked_at is null and ${active}`,
			hash(token)
		);
		if (!row) return null;
		run(
			'update device set last_seen_at = ? where id = ? and coalesce(last_seen_at, 0) < ?',
			now,
			row.device_id,
			now - TOUCH_EVERY
		);
		return {
			type: 'device',
			user: { id: row.id, name: row.name, role: row.role },
			via: null,
			projects: [row.project_id],
			canWrite: true,
			device: { id: row.device_id, name: row.device_name }
		};
	}
	if (token.startsWith('eu_')) {
		const row = get<UserRow & { token_id: string; projects: string | null; can_write: number }>(
			`select u.id, u.name, u.role, t.id token_id, t.projects, t.can_write
			 from user_token t join user u on u.id = t.user_id
			 where t.token_hash = ? and ${active}`,
			hash(token)
		);
		if (!row) return null;
		run(
			'update user_token set last_used_at = ? where id = ? and coalesce(last_used_at, 0) < ?',
			now,
			row.token_id,
			now - TOUCH_EVERY
		);
		return {
			type: 'token',
			user: { id: row.id, name: row.name, role: row.role },
			via: null,
			projects: row.projects ? JSON.parse(row.projects) : null,
			canWrite: row.can_write === 1,
			device: null
		};
	}
	return null;
}

const bearerToken = (request: Request) =>
	request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1];

export async function resolveActor(request: Request, origin: string): Promise<Actor | null> {
	const bearer = bearerToken(request);
	if (bearer) return fromToken(bearer);

	// The session cookie only counts for requests from our own pages. Browsers send Origin on
	// every cross-origin request that could change something.
	const requestOrigin = request.headers.get('origin');
	const safe = request.method === 'GET' || request.method === 'HEAD';
	if (requestOrigin ? requestOrigin !== origin : !safe) return null;

	const session = await getSession(request.headers);
	const user = session && activeUser(session.user.id);
	if (!user) return null;
	return { type: 'session', user, via: null, projects: null, canWrite: true, device: null };
}

export function mcpActor(userId: string, clientId: string): Actor | null {
	const user = activeUser(userId);
	// The consent row is what "Disconnect" deletes, so checking it here makes that immediate
	// even though access tokens are self-contained.
	const client = get<{ name: string | null }>(
		`select c.name from oauthConsent k join oauthClient c on c.clientId = k.clientId
		 where k.userId = ? and k.clientId = ?`,
		userId,
		clientId
	);
	if (!user || !client) return null;
	return {
		type: 'mcp',
		user,
		via: client.name || 'Unnamed app',
		projects: null,
		canWrite: true,
		device: null
	};
}

export const isAdmin = (actor: Actor) => actor.user.role !== 'member';

const SIGN_IN = 'Sign in, or send a valid token as "Authorization: Bearer …"';

/** Anyone at all, devices included. The SDKs show this error to people connecting a device. */
export function requireActor(actor: Actor | null, request: Request): Actor {
	if (actor) return actor;
	const device = bearerToken(request)?.startsWith('ed_');
	error(401, device ? 'This connection code is invalid or revoked' : SIGN_IN);
}

/** Any signed-in person or user token, but not a device token. */
export function requireUser(actor: Actor | null): Actor {
	if (!actor) error(401, SIGN_IN);
	if (actor.type === 'device') error(403, 'Device tokens can only send notes');
	return actor;
}

export function requireWriter(actor: Actor | null): Actor {
	const user = requireUser(actor);
	if (!user.canWrite) error(403, 'This token is read-only');
	return user;
}

/** For managing people, tokens and whole projects, which tokens and agents cannot do. */
export function requireSession(actor: Actor | null): Actor {
	const user = requireUser(actor);
	if (user.type !== 'session') error(403, 'This action requires a browser session, not a token');
	return user;
}

export function requireAdmin(actor: Actor | null): Actor {
	const user = requireSession(actor);
	if (!isAdmin(user)) error(403, 'Only the owner or an admin can do this');
	return user;
}

export function canSeeProject(actor: Actor, projectId: string) {
	return !actor.projects || actor.projects.includes(projectId);
}

/** How something somebody did is credited in the dashboard, the API and MCP. */
export const byline = (name: string, via: string | null) =>
	via ? `${via} on behalf of ${name}` : name;
