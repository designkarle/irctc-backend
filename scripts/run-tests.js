#!/usr/bin/env node
/**
 * Run one npm script in every service that defines it.
 *
 *   node scripts/run-tests.js test:unit
 *
 * The lightweight alternative to npm workspaces: each service keeps its own
 * node_modules (as its Docker image will), and we just loop over the folders.
 * A service without the script is skipped, like `npm run --if-present`.
 * Exits non-zero if any service fails, so CI (Episode 9) can gate on it.
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const SERVICES = [
     'api-gateway',
     'user-service',
     'admin-service',
     'search-service',
     'inventory-service',
     'booking-service',
     'payment-service',
     'notification-service',
];

const script = process.argv[2];
if (!script) {
     console.error('Usage: node scripts/run-tests.js <npm-script>');
     process.exit(2);
}

const root = path.join(__dirname, '..');
const results = [];

for (const service of SERVICES) {
     const pkgPath = path.join(root, service, 'package.json');
     if (!fs.existsSync(pkgPath)) continue;

     const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
     if (!pkg.scripts?.[script]) continue;

     console.log(`\n━━━ ${service}: npm run ${script} ━━━`);
     const run = spawnSync('npm', ['run', script], {
          cwd: path.join(root, service),
          stdio: 'inherit',
          shell: process.platform === 'win32', // npm is npm.cmd on Windows
     });
     results.push({ service, ok: run.status === 0 });
}

console.log(`\n━━━ ${script} summary ━━━`);
if (results.length === 0) console.log('(no service defines this script)');
for (const { service, ok } of results) console.log(`${ok ? '✔' : '✖'} ${service}`);

process.exit(results.every((r) => r.ok) ? 0 : 1);
