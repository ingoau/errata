import { requireUser } from '#lib/server/actor.ts';
import { countNotes, listNotes, noteFilter } from '#lib/server/notes.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals, url }) => {
	const actor = requireUser(locals.actor);
	const query = Object.fromEntries(url.searchParams);
	const status = query.status ?? 'open';
	const filter =
		noteFilter.safeParse({ ...query, status: status === 'all' ? undefined : status, limit: 200 })
			.data ?? noteFilter.parse({ status: 'open' });
	return {
		filter: { ...filter, status: filter.status ?? 'all' },
		notes: listNotes(actor, filter),
		counts: countNotes(actor, filter)
	};
};
