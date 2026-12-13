// .github/scripts/ci-install.sh sets aside every apt source that is not the Ubuntu archive
// before its first apt run: on 2026-12-13 packages.microsoft.com answered 403, `apt-get update`
// refused it as "no longer signed", and `playwright install-deps webkit` failed twice while
// every Ubuntu archive answered (train #690, run 49158918342).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = path.join(ROOT, '.github/scripts/ci-install.sh');

/** Run drop_foreign_sources of `script` over a directory holding `files`; its listing after. */
function dropIn(files, script = SCRIPT) {
  const dir = mkdtempSync(path.join(tmpdir(), 'osc-apt-'));
  try {
    for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
    const out = execFileSync('bash', ['-c', `source "$1" && drop_foreign_sources`, 'x', script], {
      env: { ...process.env, OSC_APT_SOURCES_DIR: dir, OSC_AS_ROOT: 'env' },
      encoding: 'utf8',
    });
    return { listing: readdirSync(dir).sort(), out };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const UBUNTU_DEB822 = 'Types: deb\nURIs: mirror+file:/etc/apt/apt-mirrors.txt\n'
  + 'Suites: noble noble-updates\nComponents: main universe\n';
const SECURITY_LIST = 'deb http://security.ubuntu.com/ubuntu noble-security main\n';
const MICROSOFT = 'deb [arch=amd64] https://packages.microsoft.com/ubuntu/24.04/prod noble main\n';
const FOREIGN_DEB822 = 'Types: deb\nURIs: https://cli.github.com/packages\n'
  + 'Suites: stable\nComponents: main\n';
const COMMENTED = '# deb http://archive.ubuntu.com/ubuntu noble main\n'
  + 'deb https://apt.example.com/repo stable main\n';

test('ci-install sets aside every apt source that is not the Ubuntu archive', () => {
  const { listing, out } = dropIn({
    'ubuntu.sources': UBUNTU_DEB822,
    'security.list': SECURITY_LIST,
    'microsoft-prod.list': MICROSOFT,
    'third-party.list': COMMENTED,
    'github-cli.sources': FOREIGN_DEB822,
  });
  assert.deepEqual(listing, [
    'github-cli.sources.oscilla-disabled',
    'microsoft-prod.list.oscilla-disabled',
    'security.list',
    'third-party.list.oscilla-disabled',
    'ubuntu.sources',
  ]);
  assert.match(out, /set aside microsoft-prod\.list: not an Ubuntu archive/);
  assert.match(out, /set aside third-party\.list/, 'a commented Ubuntu line does not keep it');
});

test('ci-install runs nothing sourced, and sets sources aside before its first apt run', () => {
  const { listing } = dropIn({});
  assert.deepEqual(listing, [], 'an empty directory stays empty');
  const text = readFileSync(SCRIPT, 'utf8');
  const configure = text.slice(text.indexOf('configure_apt() {'));
  assert.match(configure.split('\n}')[0], /^\s+drop_foreign_sources$/m,
    'configure_apt, which every apt path calls first, sets the foreign sources aside');
});

test('the check fails on the script without drop_foreign_sources', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'osc-apt-old-'));
  try {
    const old = readFileSync(SCRIPT, 'utf8')
      .replace(/\ndrop_foreign_sources\(\) \{[\s\S]*?\n\}\n/, '\n')
      .replace(/^\s+drop_foreign_sources\n/m, '');
    const script = path.join(dir, 'ci-install.sh');
    writeFileSync(script, old);
    assert.throws(() => dropIn({ 'microsoft-prod.list': MICROSOFT }, script),
      /drop_foreign_sources: command not found/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
