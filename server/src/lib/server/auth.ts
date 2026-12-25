import { NodeSqliteDialect } from '@better-auth/kysely-adapter/node-sqlite-dialect';
import { cimd } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import { mcp } from '@better-auth/mcp';
import { getAuthenticatorName, passkey } from '@better-auth/passkey';
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { genericOAuth, jwt } from 'better-auth/plugins';
import { getConfig } from './config.ts';
import { db, get, run } from './db.ts';
import { findLink, useLink, type Link } from './links.ts';
import { fetchProfile, OIDC_PROVIDER, recordSignIn } from './oidc.ts';
import { newId, serverSecret } from './secrets.ts';

/** The address of the MCP endpoint, which is also the audience of its access tokens. */
export const mcpResource = () => `${getConfig().url}/mcp`;
export const MCP_SCOPE = 'errata';

function create() {
	const config = getConfig();
	const oidc = config.auth.mode === 'oidc' ? config.auth.oidc! : null;

	return betterAuth({
		appName: 'Errata',
		baseURL: config.url,
		secret: serverSecret(),
		telemetry: { enabled: false },
		database: {
			dialect: new NodeSqliteDialect({ database: db() }),
			type: 'sqlite',
			// Both sides share one connection. Better Auth's transactions span several ticks, so
			// our own writes could land inside them; without them each statement stands alone.
			transaction: false
		},
		user: {
			additionalFields: {
				role: { type: 'string', required: true, defaultValue: 'member', input: false },
				removedAt: { type: 'number', bigint: true, required: false, input: false },
				/** OIDC: the identity provider stopped vouching for them. Cleared by signing in. */
				suspendedAt: { type: 'number', bigint: true, required: false, input: false },
				/** OIDC: when the identity provider last vouched for them. */
				verifiedAt: { type: 'number', bigint: true, required: false, input: false }
			}
		},
		// People are matched by the provider's own id for them, never by email address.
		account: { accountLinking: { enabled: false } },
		session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
		databaseHooks: {
			session: {
				create: {
					before: async ({ userId }) => {
						if (get('select 1 from user where id = ? and removedAt is not null', userId)) {
							throw new APIError('FORBIDDEN', { message: 'This account has been removed' });
						}
						if (oidc) await recordSignIn(userId);
					}
				}
			}
		},
		// Session tokens and access tokens share a signing key, so the plugin's own token
		// endpoint is turned off to keep the two from being confused.
		disabledPaths: ['/token'],
		plugins: [
			jwt({ disableSettingJwtHeader: true }),
			mcp({
				loginPage: '/login',
				consentPage: '/authorize',
				resource: mcpResource(),
				scopes: [MCP_SCOPE, 'offline_access'],
				// Older clients never ask for a refresh token, so this is how often they have to
				// sign in again. A long life is fine: mcpActor() checks every request for access.
				accessTokenExpiresIn: 60 * 60 * 24,
				refreshTokenExpiresIn: 60 * 60 * 24 * 90,
				// Dynamic registration is deprecated in the current MCP spec, but many clients
				// still depend on it. A registered client can do nothing until someone approves it.
				allowDynamicClientRegistration: true,
				allowUnauthenticatedClientRegistration: true,
				clientRegistrationDefaultApplicationType: 'infer'
			}),
			cimd({ fetchClientMetadataResource, metadataProfile: 'mcp-2026-07-28' }),
			...(oidc
				? [
						genericOAuth({
							config: [
								{
									providerId: OIDC_PROVIDER,
									discoveryUrl: `${oidc.issuer.replace(/\/$/, '')}/.well-known/openid-configuration`,
									clientId: oidc.client_id,
									clientSecret: oidc.client_secret,
									scopes: oidc.scopes,
									overrideUserInfo: true,
									getUserInfo: async (tokens) => {
										const profile = await fetchProfile(tokens.accessToken, tokens.idToken);
										return { ...profile, id: profile.sub, emailVerified: true };
									}
								}
							]
						})
					]
				: [
						passkey({
							rpName: 'Errata',
							authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
							registration: {
								requireSession: false,
								resolveUser: async ({ context }) => {
									const { link, name } = readJoinContext(context);
									if (link.kind === 'recover') {
										const user = get<{ id: string; name: string; email: string }>(
											'select id, name, email from user where id = ? and removedAt is null',
											link.user_id
										);
										if (!user) throw badRequest('That person no longer has an account');
										return { id: user.id, name: user.email, displayName: user.name };
									}
									return { id: newId(), name: emailFor(name), displayName: name };
								},
								afterVerification: async ({ ctx, context, verification }) => {
									const name = getAuthenticatorName(verification.registrationInfo?.aaguid);
									// Signed-in people adding another passkey have no link.
									if (!context) return { name };
									const join = readJoinContext(context);
									if (!useLink(join.link.id)) throw badRequest('This link was just used');
									if (join.link.kind === 'recover') return { name, userId: join.link.user_id! };
									const user = await ctx.context.internalAdapter.createUser(
										{
											name: join.name,
											email: emailFor(join.name),
											role: join.link.kind === 'setup' ? 'owner' : 'member'
										},
										{ method: 'passkey' }
									);
									return { name, userId: user.id };
								}
							}
						})
					])
		]
	});
}

const badRequest = (message: string) => new APIError('BAD_REQUEST', { message });

/** Better Auth needs an email address. People never see it except as the name of a passkey. */
const emailFor = (name: string) =>
	`${name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '.')}@${new URL(getConfig().url).hostname}`;

/** Checks what the join page sent along with the new passkey: its one-time link and a name. */
function readJoinContext(context: string | null | undefined): { link: Link; name: string } {
	let input: { token?: unknown; name?: unknown } = {};
	try {
		input = JSON.parse(context ?? '');
	} catch {
		// Falls through to the error below.
	}
	const link = typeof input.token === 'string' && findLink(input.token);
	if (!link) throw badRequest('This link has expired or was already used');
	const name = String(input.name ?? '').trim();
	if (link.kind !== 'recover') {
		if (!name || name.length > 60) throw badRequest('Enter a name of up to 60 characters');
		if (get('select 1 from user where name = ? collate nocase or email = ?', name, emailFor(name))) {
			throw badRequest('Somebody here already uses that name');
		}
	}
	if (link.kind === 'setup' && hasOwner()) throw badRequest('This server already has an owner');
	return { link, name };
}

export const hasOwner = () =>
	Boolean(get(`select 1 from user where role = 'owner' and removedAt is null`));

let instance: ReturnType<typeof create> | undefined;

export const auth = () => (instance ??= create());

export const getSession = (headers: Headers) => auth().api.getSession({ headers });
