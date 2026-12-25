// Runs when this package is installed straight from git, and after a plain `npm install` here.
// npm and pnpm install the build tools first. Bun does not, so fetch them for just this build.
import { execSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../..', import.meta.url));
const run = (command) => execSync(command, { cwd, stdio: 'inherit' });

if (existsSync(`${cwd}/node_modules/vite`)) {
	run('npm run build');
} else {
	run('bun install --ignore-scripts');
	run('bun run build');
	rmSync(`${cwd}/node_modules`, { recursive: true });
}
