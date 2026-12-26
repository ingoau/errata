import { oauthProviderClient } from '@better-auth/oauth-provider/client';
import { passkeyClient } from '@better-auth/passkey/client';
import { createAuthClient } from 'better-auth/client';

export const authClient = createAuthClient({ plugins: [passkeyClient(), oauthProviderClient()] });

/** The browser's own wording for a cancelled passkey prompt is unhelpful. */
export function passkeyError(error: { code?: string; message?: string }) {
	if (/cancel|not allowed|timed out|abort/i.test(`${error.code} ${error.message}`)) {
		return 'Passkey prompt was cancelled or timed out. Try again.';
	}
	return error.message || 'Something went wrong. Try again.';
}
