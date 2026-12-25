import { getConfig } from './config.ts';
import { all, get, run, transaction } from './db.ts';

export const OIDC_PROVIDER = 'oidc';

/** Someone the identity provider has not vouched for in this long is locked out regardless. */
export const MAX_UNVERIFIED = 24 * 60 * 60 * 1000;

interface Discovery {
	token_endpoint: string;
	userinfo_endpoint?: string;
}

let discovery: Promise<Discovery> | undefined;

function discover(): Promise<Discovery> {
	const issuer = getConfig().auth.oidc!.issuer.replace(/\/$/, '');
	return (discovery ??= fetchJson<Discovery>(`${issuer}/.well-known/openid-configuration`).catch(
		(error) => {
			discovery = undefined;
			throw error;
		}
	));
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
	const response = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
	if (!response.ok) throw new Error(`${url} answered ${response.status}`);
	return (await response.json()) as T;
}

/**
 * Reads the person's profile. Providers differ on whether groups are in the ID token or the
 * userinfo response, so both are used. The ID token is only ever one that came straight from
 * the token endpoint (Better Auth also checks its signature when signing in).
 */
export async function fetchProfile(accessToken?: string, idToken?: string) {
	const { userinfo_endpoint } = await discover();
	const claims = idToken
		? JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString())
		: {};
	const info =
		userinfo_endpoint && accessToken
			? await fetchJson<Record<string, unknown>>(userinfo_endpoint, {
					headers: { authorization: `Bearer ${accessToken}` }
				})
			: {};
	const profile = { ...claims, ...info };
	const { groups_claim, admin_group } = getConfig().auth.oidc!;
	const groups = [profile[groups_claim] ?? []].flat();
	const sub = String(profile.sub);
	return {
		sub,
		// Better Auth needs a unique address. Real ones can change hands, so make one up.
		email: `${Buffer.from(sub).toString('hex')}@oidc.invalid`,
		name: String(
			profile.name ?? profile.preferred_username ?? profile.nickname ?? profile.email ?? sub
		),
		role: groups.includes(admin_group) ? 'admin' : 'member'
	};
}

/**
 * Called as someone signs in. Better Auth has just stored their tokens, but it does not let a
 * profile set `role`, so that is done here. If the provider cannot be asked, they can't sign in.
 */
export async function recordSignIn(userId: string) {
	const account = get<{ accessToken: string | null; idToken: string | null }>(
		'select accessToken, idToken from account where userId = ? and providerId = ?',
		userId,
		OIDC_PROVIDER
	);
	const { role } = await fetchProfile(
		account?.accessToken ?? undefined,
		account?.idToken ?? undefined
	);
	run(
		'update user set verifiedAt = ?, suspendedAt = null, role = ? where id = ?',
		Date.now(),
		role,
		userId
	);
}

/**
 * Asks the identity provider whether someone still has access, by using their refresh token.
 * A refusal ends their sessions and pauses their tokens until they manage to sign in again.
 */
async function recheck(userId: string) {
	const account = get<{ id: string; refreshToken: string | null }>(
		'select id, refreshToken from account where userId = ? and providerId = ?',
		userId,
		OIDC_PROVIDER
	);
	// Without a refresh token there is nothing to ask with, so MAX_UNVERIFIED decides.
	if (!account?.refreshToken) return;
	const { client_id, client_secret } = getConfig().auth.oidc!;
	const { token_endpoint } = await discover();
	const response = await fetch(token_endpoint, {
		method: 'POST',
		signal: AbortSignal.timeout(10_000),
		body: new URLSearchParams({
			grant_type: 'refresh_token',
			refresh_token: account.refreshToken,
			client_id,
			...(client_secret && { client_secret })
		})
	});
	const tokens = (await response.json().catch(() => ({}))) as Record<string, string>;
	if (tokens.error === 'invalid_grant') return suspend(userId);
	if (!response.ok) throw new Error(`token endpoint answered ${response.status} ${tokens.error}`);
	if (tokens.refresh_token) {
		run('update account set refreshToken = ? where id = ?', tokens.refresh_token, account.id);
	}
	const { role } = await fetchProfile(tokens.access_token, tokens.id_token);
	run('update user set verifiedAt = ?, role = ? where id = ?', Date.now(), role, userId);
}

function suspend(userId: string) {
	transaction(() => {
		run('update user set suspendedAt = ? where id = ?', Date.now(), userId);
		run('delete from session where userId = ?', userId);
	});
	console.log(`The identity provider no longer vouches for user ${userId}; access suspended`);
}

const interval = () => getConfig().auth.oidc!.recheck_minutes * 60_000;

async function recheckAll() {
	const due = Date.now() - interval();
	const users = all<{ id: string }>(
		'select id from user where suspendedAt is null and coalesce(verifiedAt, 0) < ?',
		due
	);
	for (const { id } of users) {
		await recheck(id).catch((error) => {
			console.warn(`Could not recheck user ${id} with the identity provider: ${error.message}`);
		});
	}
}

export function startRechecking() {
	const loop = async () => {
		await recheckAll();
		setTimeout(loop, Math.min(60_000, interval())).unref();
	};
	void loop();
}
