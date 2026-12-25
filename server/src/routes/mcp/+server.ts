import { handleMcp } from '#lib/server/mcp.ts';
import type { RequestHandler } from './$types';

// The endpoint is stateless, so POST is the only method; SvelteKit answers 405 to the rest.
export const POST: RequestHandler = ({ request }) => handleMcp(request);
