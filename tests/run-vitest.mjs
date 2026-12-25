/**
 * `npm test` launcher. On Windows a terminal can start in `d:\…` while Node resolves packages as
 * `D:\…`; the two spellings load two copies of Vitest's runner and every suite fails at startup
 * with "Cannot read properties of undefined (reading 'config')". Start Vitest from one spelling.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const cwd = process.cwd().replace(/^[a-z]:/, (drive) => drive.toUpperCase());
const vitestBin = path.join(cwd, 'node_modules', 'vitest', 'vitest.mjs');
const { status } = spawnSync(process.execPath, [vitestBin, ...process.argv.slice(2)], { cwd, stdio: 'inherit' });
process.exit(status ?? 1);
