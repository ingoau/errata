import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getConfig } from './config.ts';

export const newId = () => randomUUID();

/** Tokens are 256 random bits, so a plain hash is enough: there is nothing to brute-force. */
export const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export const newToken = (prefix: string) => prefix + randomBytes(32).toString('base64url');

let secret: string | undefined;

/** The server's signing secret, created on first run and kept in the data directory. */
export function serverSecret(): string {
	if (secret) return secret;
	const path = join(getConfig().data_dir, 'secret');
	if (!existsSync(path)) writeFileSync(path, randomBytes(32).toString('base64url'), { mode: 0o600 });
	return (secret = readFileSync(path, 'utf8').trim());
}
