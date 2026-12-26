import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parse } from 'smol-toml';
import { z } from 'zod';

const oidc = z.strictObject({
	/** Shown on the sign-in button. */
	name: z.string().default('single sign-on'),
	issuer: z.url(),
	client_id: z.string().min(1),
	client_secret: z.string().optional(),
	client_secret_file: z.string().optional(),
	scopes: z.array(z.string()).default(['openid', 'profile', 'email', 'offline_access']),
	groups_claim: z.string().default('groups'),
	admin_group: z.string().min(1),
	/** How often to ask the identity provider whether each person still has access. */
	recheck_minutes: z.number().positive().default(15)
});

const schema = z
	.strictObject({
		/** Public address of this server, exactly as people type it. */
		url: z.url().transform((url) => new URL(url).origin),
		port: z.int().default(3000),
		data_dir: z.string().default('./data'),
		max_attachment_mb: z.number().positive().default(500),
		auth: z
			.strictObject({ mode: z.enum(['passkey', 'oidc']).default('passkey'), oidc: oidc.optional() })
			.prefault({})
	})
	.refine((config) => config.auth.mode !== 'oidc' || config.auth.oidc, {
		message: 'auth.mode is "oidc", which requires an [auth.oidc] section',
		path: ['auth', 'oidc']
	});

export type Config = z.infer<typeof schema>;

export const configPath = resolve(process.env.ERRATA_CONFIG ?? 'errata.toml');

function load(): Config {
	if (!existsSync(configPath)) {
		throw new Error(
			`No config file at ${configPath}. Copy errata.example.toml there, or set ERRATA_CONFIG to its path.`
		);
	}
	const result = schema.safeParse(parse(readFileSync(configPath, 'utf8')));
	if (!result.success) {
		throw new Error(`Invalid config in ${configPath}:\n${z.prettifyError(result.error)}`);
	}
	const config = result.data;
	// Relative paths are relative to the config file, not to wherever the server was started.
	const base = dirname(configPath);
	config.data_dir = resolve(base, config.data_dir);
	if (config.auth.oidc?.client_secret_file) {
		config.auth.oidc.client_secret = readFileSync(
			resolve(base, config.auth.oidc.client_secret_file),
			'utf8'
		).trim();
	}
	return config;
}

let cached: Config | undefined;

/** Read lazily, so that `vite build` works without a config file. */
export function getConfig(): Config {
	return (cached ??= load());
}
