const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const script = path.join(root, 'scripts', 'publish-openclaw-skills.js');

test('publishing passes arguments without a shell', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ponytail-clawhub-'));
  const capture = path.join(dir, 'args.json');
  const executable = path.join(dir, 'clawhub');
  fs.writeFileSync(executable, `#!/usr/bin/env node\nrequire('node:fs').writeFileSync(${JSON.stringify(capture)}, JSON.stringify(process.argv.slice(2)));\n`);
  fs.chmodSync(executable, 0o755);

  try {
    const result = spawnSync(process.execPath, [script, '--dry-run; touch injected'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}${path.delimiter}${process.env.PATH}` },
    });

    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(fs.readFileSync(capture, 'utf8')).slice(-1), ['--dry-run; touch injected']);
    assert.equal(fs.existsSync(path.join(root, 'injected')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
