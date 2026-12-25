import { error } from '@sveltejs/kit';
import { z } from 'zod';

export async function readBody<T extends z.ZodType>(request: Request, schema: T): Promise<z.output<T>> {
	const body = await request.json().catch(() => error(400, 'The request body is not valid JSON'));
	return check(body, schema);
}

export function check<T extends z.ZodType>(value: unknown, schema: T): z.output<T> {
	const result = schema.safeParse(value);
	if (!result.success) error(400, z.prettifyError(result.error));
	return result.data;
}

export const done = () => new Response(null, { status: 204 });

export const name = (what: string) =>
	z
		.string({ error: `Enter a name for the ${what}` })
		.trim()
		.min(1, `Enter a name for the ${what}`)
		.max(100, 'Names can be up to 100 characters');
