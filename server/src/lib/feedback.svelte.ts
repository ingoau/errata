import { version } from '../../package.json';

export const feedback = $state({ enabled: false, problem: '' });
const enabledKey = 'errata.enabled';

async function load() {
	const sdk = await import('../../../dist/index.js');
	sdk.configure({ version, commit: import.meta.env.VITE_GIT_COMMIT });
	return sdk;
}

/** Importing the SDK resumes pending uploads. Leave it unloaded while switched off. */
export function startFeedback() {
	try {
		feedback.enabled = localStorage.getItem(enabledKey) === '1';
	} catch {
		feedback.enabled = false;
	}
	if (feedback.enabled) void load().catch(() => {}); // Retry when opening the form.
}

export async function setFeedback(enabled: boolean) {
	feedback.problem = '';
	if (enabled) {
		try {
			const sdk = await load();
			sdk.setEnabled(true);
			feedback.enabled = sdk.isEnabled();
		} catch {
			feedback.problem = 'Could not load Errata. Check your connection and try again.';
			return;
		}
	} else {
		// Turning off must also work when the SDK chunk is unavailable.
		try {
			localStorage.removeItem(enabledKey);
			feedback.enabled = false;
		} catch {
			// Keep the previous state and report the failed change below.
		}
	}
	if (feedback.enabled !== enabled) feedback.problem = 'Allow browser storage to change this setting.';
}

export async function writeFeedback() {
	if (!feedback.enabled) return;
	try {
		const sdk = await load();
		await sdk.open({ screen: location.pathname });
	} catch {
		window.alert('Could not open the note form. Check your connection and try again.');
	}
}
