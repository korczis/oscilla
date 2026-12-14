// .github/scripts/ci-install.sh sets aside every apt source that is not the Ubuntu archive
// before its first apt run: on 2026-12-13 packages.microsoft.com answered 403, `apt-get update`
// refused it as "no longer signed", and `playwright install-deps webkit` failed twice while
// every Ubuntu archive answered (train #690, run 49158918342). It judges lines, not files
// (R073): a file mixing an Ubuntu entry with a foreign one keeps only its Ubuntu entries, and
// /etc/apt/sources.list is read the same way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdtempSync, mkdirSync, writeFileSync, readdirSync, readFileSync, rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = path.join(ROOT, '.github/scripts/ci-install.sh');

/**
 * Run drop_foreign_sources of `script` over a sources.list.d holding `files` and, when `list`
 * is given, a sources.list holding it. Returns the directory's listing after, the script's
 * output and `read(name)`, the text of a file of the directory ('sources.list': the list).
 */
function dropIn(files, script = SCRIPT, list = null) {
  const root = mkdtempSync(path.join(tmpdir(), 'osc-apt-'));
  const dir = path.join(root, 'sources.list.d');
  const listFile = path.join(root, 'sources.list');
  try {
    mkdirSync(dir);
    if (list !== null) writeFileSync(listFile, list);
    for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
    const out = execFileSync('bash', ['-c', `source "$1" && drop_foreign_sources`, 'x', script], {
      env: { ...process.env, OSC_APT_SOURCES_DIR: dir, OSC_APT_SOURCES_LIST: listFile,
        OSC_AS_ROOT: 'env' },
      encoding: 'utf8',
    });
    const texts = {};
    for (const name of readdirSync(dir)) texts[name] = readFileSync(path.join(dir, name), 'utf8');
    for (const name of readdirSync(root).filter((n) => n.startsWith('sources.list'))) {
      if (name !== 'sources.list.d') texts[name] = readFileSync(path.join(root, name), 'utf8');
    }
    return { listing: readdirSync(dir).sort(), out, read: (name) => texts[name] };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** The lines apt reads: neither blank nor a comment. */
const active = (text) => text.split('\n').filter((l) => l.trim() && !/^\s*#/.test(l));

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

const ARCHIVE_LIST = 'deb http://archive.ubuntu.com/ubuntu noble main universe\n';
const MIXED_DEB822 = `${UBUNTU_DEB822}\n${FOREIGN_DEB822}Enabled: yes\n`;

test('R073: a one-line file keeps its Ubuntu lines and loses only its foreign ones', () => {
  const { listing, out, read } = dropIn({ 'mixed.list': `${ARCHIVE_LIST}${MICROSOFT}` });
  assert.deepEqual(listing, ['mixed.list', 'mixed.list.oscilla-disabled']);
  assert.deepEqual(active(read('mixed.list')), [ARCHIVE_LIST.trim()],
    'the Ubuntu line stays, the Microsoft line is commented out');
  assert.match(read('mixed.list'), /^# oscilla-disabled .*packages\.microsoft\.com/m);
  assert.equal(read('mixed.list.oscilla-disabled'), `${ARCHIVE_LIST}${MICROSOFT}`,
    'the original is kept beside it');
  assert.match(out, /kept the 1 Ubuntu entries of mixed\.list, disabled its 1 foreign/);
});

test('R073: a deb822 file keeps its Ubuntu stanza and disables its foreign one', () => {
  const { listing, read } = dropIn({ 'mixed.sources': MIXED_DEB822 });
  assert.deepEqual(listing, ['mixed.sources', 'mixed.sources.oscilla-disabled']);
  const [ubuntu, foreign, ...rest] = read('mixed.sources').trim().split(/\n\s*\n/);
  assert.deepEqual(rest, [], 'two stanzas');
  assert.equal(`${ubuntu}\n`, UBUNTU_DEB822, 'the Ubuntu stanza is unchanged');
  assert.match(foreign, /^URIs: https:\/\/cli\.github\.com\/packages$/m);
  assert.deepEqual(foreign.split('\n').filter((l) => /^enabled:/i.test(l)), ['Enabled: no'],
    'the foreign stanza is disabled, its Enabled: yes replaced');
});

test('R073: a stanza mixing an Ubuntu URI with a foreign one keeps only its Ubuntu URIs', () => {
  const head = 'Types: deb\nURIs: http://archive.ubuntu.com/ubuntu\n'
    + ' https://packages.microsoft.com/ubuntu/24.04/prod\nSuites: noble\n';
  const tail = 'Types: deb\nURIs: https://cli.github.com/packages\n'
    + ' http://security.ubuntu.com/ubuntu\nSuites: stable\n';
  const inline = 'Types: deb\n'
    + 'URIs: http://ports.ubuntu.com/ubuntu-ports https://apt.example.com/repo\nSuites: noble\n';
  const { listing, read } = dropIn({ 'mixed.sources': `${head}\n${tail}\n${inline}` });
  assert.deepEqual(listing, ['mixed.sources', 'mixed.sources.oscilla-disabled']);
  const stanzas = read('mixed.sources').trim().split(/\n\s*\n/);
  assert.deepEqual(stanzas, [
    'Types: deb\nURIs: http://archive.ubuntu.com/ubuntu\nSuites: noble',
    'Types: deb\nURIs: http://security.ubuntu.com/ubuntu\nSuites: stable',
    'Types: deb\nURIs: http://ports.ubuntu.com/ubuntu-ports\nSuites: noble',
  ], 'a foreign URI goes, on the URIs line or a continuation line, and the stanza stays enabled');
  assert.doesNotMatch(read('mixed.sources'), /^Enabled:/m);
});

test('R073: a stanza already Enabled: no is neither counted nor rewritten', () => {
  const off = 'Types: deb\nURIs: https://ppa.example.com/repo\nEnabled: no\nSuites: s\n';
  const { listing, read, out } = dropIn({ 'quiet.sources': `${UBUNTU_DEB822}\n${off}` });
  assert.deepEqual(listing, ['quiet.sources'], 'nothing foreign is enabled, so nothing is touched');
  assert.equal(read('quiet.sources'), `${UBUNTU_DEB822}\n${off}`);
  assert.equal(out, '');
});

test('R073: an indented deb line is an entry too', () => {
  const indented = `  ${MICROSOFT}`;
  const { read } = dropIn({ 'indented.list': `${ARCHIVE_LIST}${indented}` });
  assert.deepEqual(active(read('indented.list')), [ARCHIVE_LIST.trim()],
    'the indented foreign line is commented out');
  assert.equal(read('indented.list.oscilla-disabled'), `${ARCHIVE_LIST}${indented}`);
});

test('R073: /etc/apt/sources.list is read the same way', () => {
  const mixed = dropIn({}, SCRIPT, `# a comment\n${SECURITY_LIST}${MICROSOFT}`);
  assert.deepEqual(active(mixed.read('sources.list')), [SECURITY_LIST.trim()]);
  assert.equal(mixed.read('sources.list.oscilla-disabled'),
    `# a comment\n${SECURITY_LIST}${MICROSOFT}`);
  const foreign = dropIn({}, SCRIPT, MICROSOFT);
  assert.equal(foreign.read('sources.list'), undefined, 'a foreign-only list is set aside');
  assert.equal(foreign.read('sources.list.oscilla-disabled'), MICROSOFT);
  const image = '# Ubuntu sources have moved to /etc/apt/sources.list.d/ubuntu.sources\n';
  const kept = dropIn({}, SCRIPT, image);
  assert.equal(kept.read('sources.list'), image, "the runner image's comment-only list stays");
  assert.equal(kept.read('sources.list.oscilla-disabled'), undefined);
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
