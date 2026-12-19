// The mesh declarations under .ai/repo/mesh/ are published with this public repository, so
// they name no address and no host (#715): no IPv4 address but the multicast group, no
// tailnet (.ts.net) or mDNS (.local) name, no rendezvous endpoint, and every trusted key
// labelled only by its node id. Discovery is multicast on the local segment and Tailscale.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const DIR = new URL('../../.ai/repo/mesh/', import.meta.url);
const IPV4 = /\b(\d{1,3})\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g;
const HOST = /[a-z0-9-]+\.(ts\.net|local)\b/gi;

export function meshProblems(text) {
  const problems = [];
  let section = '';
  let list = '';
  text.split('\n').forEach((raw, i) => {
    const n = i + 1;
    const line = raw.replace(/\s+$/, '');
    const top = /^([a-z_]+):/.exec(line);
    if (top) section = top[1];
    const key = /^ {2}([a-z_]+):/.exec(line);
    if (key) list = key[1];
    for (const [, first] of line.matchAll(IPV4)) {
      const multicast = Number(first) >= 224 && Number(first) <= 239;
      const group = section === 'multicast' && /^ {2}group:/.test(line);
      if (!(multicast && group)) problems.push(`line ${n}: an IPv4 address`);
    }
    if (line.match(HOST)) problems.push(`line ${n}: a tailnet or mDNS host name`);
    if (section === 'rendezvous' && /^ {2}endpoints:/.test(line)
      && !/^ {2}endpoints: \[\]$/.test(line)) {
      problems.push(`line ${n}: rendezvous endpoints are not []`);
    }
    if (section === 'rendezvous' && list === 'endpoints' && /^ {4}- /.test(line)) {
      problems.push(`line ${n}: a rendezvous endpoint`);
    }
    if (section === 'trust' && list === 'allow' && /^ {4}- /.test(line)
      && !/^ {4}- [A-Za-z0-9+/=]+ {2}# node [0-9a-f]+$/.test(line)) {
      problems.push(`line ${n}: a trusted key labelled by more than its node id`);
    }
  });
  return problems;
}

const files = readdirSync(DIR).filter((f) => f.endsWith('.yaml'));

test('every mesh declaration names no address and no host', () => {
  assert.ok(files.length > 0, 'a mesh declaration is committed');
  for (const f of files) {
    assert.deepEqual(meshProblems(readFileSync(new URL(f, DIR), 'utf8')), [], f);
  }
});

test('mutation: an address, a host name, an endpoint or a host label is named', () => {
  const ok = [
    'multicast:',
    '  group: 239.255.77.77',
    'rendezvous:',
    '  endpoints: []',
    'trust:',
    '  allow:',
    '    - QUJDRA==  # node 641bdb94',
  ].join('\n');
  assert.deepEqual(meshProblems(ok), []);
  const swap = (from, to) => {
    const v = ok.replace(from, to);
    assert.notEqual(v, ok, `${from} is in the fixture`);
    return meshProblems(v);
  };
  assert.deepEqual(swap('239.255.77.77', '192.0.2.7'), ['line 2: an IPv4 address']);
  assert.deepEqual(swap('endpoints: []', 'endpoints:\n    - 198.51.100.7:8791'),
    ['line 4: rendezvous endpoints are not []', 'line 5: an IPv4 address',
      'line 5: a rendezvous endpoint']);
  assert.deepEqual(swap('endpoints: []', 'endpoints:\n    - box.example.ts.net:8791'),
    ['line 4: rendezvous endpoints are not []', 'line 5: a tailnet or mDNS host name',
      'line 5: a rendezvous endpoint']);
  assert.deepEqual(swap('# node 641bdb94', '# node 641bdb94 (example-host)'),
    ['line 7: a trusted key labelled by more than its node id']);
  assert.deepEqual(swap('# node 641bdb94', '# box.local'),
    ['line 7: a tailnet or mDNS host name',
      'line 7: a trusted key labelled by more than its node id']);
  assert.deepEqual(swap('multicast:', 'other:\n  group: 239.255.77.77\nmulticast:'),
    ['line 2: an IPv4 address']);
});
