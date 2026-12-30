/**
 * Runs the action for a pressed key. Keys do nothing while someone is typing or has a dialog or
 * menu open, except that Escape leaves a field.
 */
export function shortcuts(actions: Record<string, () => void>) {
	return (event: KeyboardEvent) => {
		if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
		const target = event.target as HTMLElement;
		if (target.closest?.('[role=dialog], [role=alertdialog], [role=menu], [role=listbox], .cm-editor')) return;
		if (target.matches?.('input:not([type=checkbox], [type=radio]), textarea, select')) {
			if (event.key === 'Escape') {
				event.preventDefault();
				target.blur();
			}
			return;
		}
		// Enter already has a meaning on these.
		if (event.key === 'Enter' && target.closest?.('a, button, input')) return;
		const action = actions[event.key];
		if (!action) return;
		event.preventDefault();
		action();
	};
}

/** For the fields of a form: Ctrl or Command with Enter sends it. */
export function sendOnEnter(event: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) {
	if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
		event.preventDefault();
		event.currentTarget.form?.requestSubmit();
	}
}
