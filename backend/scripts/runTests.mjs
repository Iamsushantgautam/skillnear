import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const testsDir = path.resolve(__dirname, '..', 'tests');

const files = fs
    .readdirSync(testsDir)
    .filter((name) => name.endsWith('.test.mjs'))
    .sort()
    .map((name) => path.join(testsDir, name));

if (files.length === 0) {
    console.error('No test files found in backend/tests.');
    process.exit(1);
}

const result = spawnSync(process.execPath, ['--test', ...files], {
    stdio: 'inherit',
    env: {
        ...process.env,
        NODE_ENV: 'test',
    },
});

process.exit(result.status ?? 1);
