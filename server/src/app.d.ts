import type { Actor } from '#lib/server/actor.ts';

declare global {
	namespace App {
		interface Locals {
			/** Who is making this request, or null when nobody is signed in. */
			actor: Actor | null;
		}
	}
}

export {};
