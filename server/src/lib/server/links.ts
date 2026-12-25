import { getConfig } from './config.ts';
import { get, run, transaction } from './db.ts';
import { hash, newId, newToken } from './secrets.ts';

/**
 * One-time links that let someone register a passkey without being signed in.
 * - setup: claims a new server and creates the owner
 * - invite: creates a member
 * - recover: adds a passkey to an existing person (made by the CLI for a locked-out owner)
 */
export type LinkKind = 'setup' | 'invite' | 'recover';
export interface Link {
	id: string;
	kind: LinkKind;
	user_id: string | null;
	created_by: string | null;
	created_at: number;
	expires_at: number | null;
}

const DAY = 24 * 60 * 60 * 1000;
const lifetime: Record<LinkKind, number | null> = { setup: null, invite: 7 * DAY, recover: DAY };

export function createLink(kind: LinkKind, options: { userId?: string; createdBy?: string } = {}) {
	const token = newToken('');
	const now = Date.now();
	const expiresAt = lifetime[kind] && now + lifetime[kind];
	transaction(() => {
		// A new setup or recovery link replaces any earlier one.
		if (kind !== 'invite') run('delete from link where kind = ?', kind);
		run(
			`insert into link (id, kind, token_hash, user_id, created_by, created_at, expires_at)
			 values (?, ?, ?, ?, ?, ?, ?)`,
			newId(),
			kind,
			hash(token),
			options.userId ?? null,
			options.createdBy ?? null,
			now,
			expiresAt
		);
	});
	return { url: `${getConfig().url}/join/${token}`, expiresAt };
}

const usable = 'used_at is null and (expires_at is null or expires_at > ?)';

export function findLink(token: string): Link | undefined {
	return get<Link>(
		`select id, kind, user_id, created_by, created_at, expires_at from link
		 where token_hash = ? and ${usable}`,
		hash(token),
		Date.now()
	);
}

/** Marks the link used. Returns false if somebody else got there first. */
export function useLink(id: string): boolean {
	const now = Date.now();
	return run(`update link set used_at = ? where id = ? and ${usable}`, now, id, now) === 1;
}
