import { error } from '@sveltejs/kit';
import { byline, isAdmin, type Actor } from './actor.ts';
import { getConfig } from './config.ts';
import { all, get, run, transaction } from './db.ts';
import { createLink } from './links.ts';
import { hash, newId, newToken } from './secrets.ts';

export interface Person {
	id: string;
	name: string;
	role: 'owner' | 'admin' | 'member';
	/** True when an identity provider has withdrawn their access. */
	suspended: boolean;
	me: boolean;
}

export function listPeople(actor: Actor): Person[] {
	return all<Omit<Person, 'me' | 'suspended'> & { suspendedAt: number | null }>(
		`select id, name, role, suspendedAt from user where removedAt is null
		 order by role = 'member', name collate nocase`
	).map(({ suspendedAt, ...person }) => ({
		...person,
		suspended: suspendedAt !== null,
		me: person.id === actor.user.id
	}));
}

function requirePasskeyMode() {
	if (getConfig().auth.mode !== 'passkey') {
		error(400, 'Your identity provider manages access in OIDC mode');
	}
}

export function invite(actor: Actor) {
	requirePasskeyMode();
	return createLink('invite', { createdBy: actor.user.id });
}

export const listInvites = () =>
	all<{ id: string; createdAt: number; expiresAt: number }>(
		`select id, created_at createdAt, expires_at expiresAt from link
		 where kind = 'invite' and used_at is null and expires_at > ? order by created_at desc`,
		Date.now()
	);

export const cancelInvite = (id: string) => run(`delete from link where kind = 'invite' and id = ?`, id);

/**
 * Removes a person and everything they could use to get back in, in one step. The user row
 * stays, marked as removed, so that their notes and comments still say who wrote them.
 */
export function removePerson(actor: Actor, id: string) {
	requirePasskeyMode();
	const person = get<{ role: string }>('select role from user where id = ? and removedAt is null', id);
	if (!person) error(404, 'Person not found');
	if (id === actor.user.id || person.role === 'owner') {
		error(400, 'Transfer ownership before removing the owner');
	}
	const now = Date.now();
	transaction(() => {
		run('update user set removedAt = ? where id = ?', now, id);
		for (const table of [
			'session',
			'account',
			'passkey',
			'oauthConsent',
			'oauthAccessToken',
			'oauthRefreshToken'
		]) {
			run(`delete from ${table} where userId = ?`, id);
		}
		run('delete from user_token where user_id = ?', id);
		run('delete from link where user_id = ? and used_at is null', id);
		run('update device set revoked_at = ? where created_by = ? and revoked_at is null', now, id);
	});
}

export function transferOwnership(actor: Actor, id: string) {
	requirePasskeyMode();
	if (actor.user.role !== 'owner') error(403, 'Only the owner can transfer ownership');
	if (id === actor.user.id) error(400, 'You are already the owner');
	transaction(() => {
		if (!run(`update user set role = 'owner' where id = ? and removedAt is null`, id)) {
			error(404, 'Person not found');
		}
		run(`update user set role = 'member' where id = ?`, actor.user.id);
	});
}

export interface UserToken {
	id: string;
	name: string;
	/** Project names, or null for every project. */
	projects: string[] | null;
	canWrite: boolean;
	createdAt: number;
	lastUsedAt: number | null;
}

export function listTokens(actor: Actor): UserToken[] {
	const names = new Map(
		all<{ id: string; name: string }>('select id, name from project').map((p) => [p.id, p.name])
	);
	return all<Omit<UserToken, 'projects' | 'canWrite'> & { projects: string; canWrite: number }>(
		`select id, name, projects, can_write canWrite, created_at createdAt, last_used_at lastUsedAt
		 from user_token where user_id = ? order by created_at desc`,
		actor.user.id
	).map((row) => ({
		...row,
		canWrite: row.canWrite === 1,
		projects:
			row.projects &&
			(JSON.parse(row.projects) as string[]).map((id) => names.get(id) ?? 'Deleted project')
	})) as UserToken[];
}

export function createToken(
	actor: Actor,
	input: { name: string; projects: string[] | null; canWrite: boolean }
) {
	const token = newToken('eu_');
	run(
		`insert into user_token (id, user_id, name, token_hash, projects, can_write, created_at)
		 values (?, ?, ?, ?, ?, ?, ?)`,
		newId(),
		actor.user.id,
		input.name,
		hash(token),
		input.projects && JSON.stringify(input.projects),
		input.canWrite ? 1 : 0,
		Date.now()
	);
	return { token };
}

export function deleteToken(actor: Actor, id: string) {
	if (!run('delete from user_token where id = ? and user_id = ?', id, actor.user.id)) {
		error(404, 'Token not found');
	}
}

export interface ConnectedApp {
	id: string;
	name: string;
	byline: string;
	connectedAt: string;
}

/** MCP clients this person has approved. */
export function listApps(actor: Actor): ConnectedApp[] {
	return all<{ id: string; name: string | null; connectedAt: string }>(
		`select k.id, c.name, k.createdAt connectedAt from oauthConsent k
		 join oauthClient c on c.clientId = k.clientId where k.userId = ? order by k.createdAt desc`,
		actor.user.id
	).map((row) => {
		const name = row.name || 'Unnamed app';
		return { ...row, name, byline: byline(actor.user.name, name) };
	});
}

export function disconnectApp(actor: Actor, id: string) {
	const consent = get<{ clientId: string }>(
		'select clientId from oauthConsent where id = ? and userId = ?',
		id,
		actor.user.id
	);
	if (!consent) error(404, 'Connected agent not found');
	transaction(() => {
		for (const table of ['oauthConsent', 'oauthAccessToken', 'oauthRefreshToken']) {
			run(
				`delete from ${table} where userId = ? and clientId = ?`,
				actor.user.id,
				consent.clientId
			);
		}
	});
}

export const canManagePeople = (actor: Actor) =>
	isAdmin(actor) && getConfig().auth.mode === 'passkey';
