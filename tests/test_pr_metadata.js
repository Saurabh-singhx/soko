const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { validatePrMetadata } = require('../scripts/ci/pr_metadata.cjs');

const valid = [
  { title: 'docs: establish agent workflow', branch: 'docs/agent-workflow', author: 'saurabh' },
  { title: 'fix(ui)!: remove unsafe behavior', branch: 'fix/unsafe-behavior', author: 'saurabh' },
  { title: 'build(deps-dev): bump vite', branch: 'dependabot/npm_and_yarn/vite-8', author: 'dependabot[bot]' },
  { title: 'fix: repair tray icon', branch: 'my-work', author: 'external-user', headRepository: 'external-user/soko', baseRepository: 'Saurabh-singhx/soko' },
];
for (const input of valid) assert.deepEqual(validatePrMetadata(input), [], input.title);

const invalid = [
  { title: 'update code', branch: 'fix/valid', author: 'saurabh' },
  { title: 'fix: ', branch: 'fix/valid', author: 'saurabh' },
  { title: 'fix: good\nmalicious line', branch: 'fix/valid', author: 'saurabh' },
  { title: 'fix: valid', branch: 'invalid branch', author: 'saurabh' },
  { title: 'fix: valid', branch: 'fix/topic;echo-bad', author: 'saurabh' },
  { title: 'fix: valid', branch: 'dependabot/fake', author: 'external-user' },
  { title: 'fix: valid', branch: 'my-work', author: 'external-user', headRepository: 'Saurabh-singhx/soko', baseRepository: 'Saurabh-singhx/soko' },
  { title: 'fix: valid', branch: 'my-work', author: 'external-user', headRepository: '', baseRepository: 'Saurabh-singhx/soko' },
  { title: 'update code', branch: 'my-work', author: 'external-user', headRepository: 'external-user/soko', baseRepository: 'Saurabh-singhx/soko' },
];
for (const input of invalid) assert.ok(validatePrMetadata(input).length > 0, JSON.stringify(input));

const script = path.resolve(__dirname, '../scripts/ci/pr_metadata.cjs');
const accepted = spawnSync(process.execPath, [script], {
  env: { ...process.env, PR_TITLE: valid[0].title, PR_BRANCH: valid[0].branch, PR_AUTHOR: valid[0].author },
  encoding: 'utf8',
});
assert.equal(accepted.status, 0, accepted.stderr);
const rejected = spawnSync(process.execPath, [script], {
  env: { ...process.env, PR_TITLE: invalid[4].title, PR_BRANCH: invalid[4].branch, PR_AUTHOR: invalid[4].author },
  encoding: 'utf8',
});
assert.equal(rejected.status, 1);
assert.match(rejected.stderr, /::error::PR branch/);
assert.ok(!rejected.stderr.includes('echo-bad'), 'untrusted branch text must not enter workflow logs');

const forkAccepted = spawnSync(process.execPath, [script], {
  env: { ...process.env, PR_TITLE: 'fix: repair tray icon', PR_BRANCH: 'my-work', PR_AUTHOR: 'external-user', PR_HEAD_REPOSITORY: 'external-user/soko', PR_BASE_REPOSITORY: 'Saurabh-singhx/soko' },
  encoding: 'utf8',
});
assert.equal(forkAccepted.status, 0, forkAccepted.stderr);

console.log('PASS: PR metadata accepts fork branches while rejecting malformed titles and forged internal branches');
