import { version } from '../../package.json';

export const feedback = $state({ enabled: false, problem: '' });

async function load() {
	const sdk = await import('../../../dist/index.js');
	sdk.configure({ version, commit: import.meta.env.VITE_GIT_COMMIT });
	return sdk;
}

/** Importing the SDK resumes pending uploads. Leave it unloaded while switched off. */
export function startFeedback() {
	try {
		feedback.enabled = localStorage.getItem('errata.enabled') === '1';
	} catch {
		feedback.enabled = false;
	}
	if (feedback.enabled) void load().catch(() => {}); // Retry when opening the form.
}

export async function setFeedback(enabled: boolean) {
	feedback.problem = '';
	try {
		const sdk = await load();
		sdk.setEnabled(enabled);
		feedback.enabled = sdk.isEnabled();
		if (feedback.enabled !== enabled) feedback.problem = 'Allow browser storage to change this setting.';
	} catch {
		feedback.problem = 'Could not load Errata. Check your connection and try again.';
	}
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
