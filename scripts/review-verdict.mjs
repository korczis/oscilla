#!/usr/bin/env node
// project.review-verdict: a PR touching a guarded path merges only with a recorded review
// verdict for the content that was reviewed.
//
//   node scripts/review-verdict.mjs --pr <number> [--pr-json <file>] [--own-list]
//        [--repo <dir>] [--head <ref>] [--base <ref> | --base-branch <ref>]
//   node scripts/review-verdict.mjs --content [--list] [--own-list] [--head <ref>]
//        [--base <ref> | --base-branch <ref>]
//        # print the digest a verdict records (and, with --list, the paths it covers)
//
// The verdict is .ai/repo/reviews/<pr>.yaml in the head commit:
//
//   schema: review-verdict/v1
//   pr: 160
//   verdict: merge                  # merge | changes-requested
//   reviewer: oscilla-25            # the reviewing session; not the session that built the change
//   content: <sha256>               # printed by `--content` at the reviewed head
//   findings:                       # every finding of the review; [] when there was none
//     - { id: R1, severity: P1, status: closed, title: ... }
//
// `content` is a SHA-256 over the guarded paths the pull request changes: every guarded path
// that differs between the merge base and the head, as its mode, blob and name at the head
// (a deletion as such). It is the PR's own guarded content and not the head's tree, so:
//   - committing the verdict does not change it (the verdict is not a guarded path);
//   - a commit that touches no guarded path does not change it: such a commit would need no
//     verdict on its own, and dist/index.html, rebuilt at every merge of main that touched
//     src/, is tied to its tree by `npm run build:check`;
//   - a merge of main that leaves the PR's guarded paths as they were does not change it (the
//     merge base moves with the head, and the difference between them stays the same);
//   - a commit that changes, adds or drops a guarded path of the PR does, and so does a merge
//     of main that changes a guarded file the PR also changes (conflicting or not), that
//     lands a guarded change the PR carried, or that brings a longer guarded list which now
//     covers a path of the PR.
// Which paths are guarded is the base branch's copy of this program's GUARDED list, because
// CI judges with that copy (.github/scripts/base-rule.sh): `--content` reads the list from
// <base-branch>:scripts/review-verdict.mjs (or <base>:, given --base) and says on stderr which
// list it used, and `--pr` judges with the same list (#696 R9), so the local check accepts the
// digest `--content` prints. A pull request that adds to the list (R069, R073) is judged by
// the base's shorter list until it lands, and the head's own list would give a digest CI
// refuses as stale (#685, #696; R074). `--own-list` uses the list of the copy that runs, in
// either mode, and so does a base with no readable list. Run by base-rule.sh, the copy is told
// whose it is (REVIEW_VERDICT_RUNS_AS) and judges with its own list: in the merge queue the
// --base-branch is HEAD^1, whose list may be longer than the copy's (R075). The name counts
// only for a copy inside the directory base-rule.sh extracted (REVIEW_VERDICT_BASE_COPY);
// exported in a shell it is ignored, with a line saying so (R077).
// Whether the reviewer is independent of the builder is not something this program can know.
//
// A train (.ai/repo/skills/merge-train/SKILL.md, ADR 0055) is also judged by its members' own
// verdicts. Given the pull request's title, body and head branch (--pr-json <file>, the JSON of
// `gh pr view --json title,body,headRefName`, or the same file named by the environment variable
// PR_JSON), a pull request is a train when scripts/fail-first.mjs would call it one (a train/...
// branch, a train title) or when its body carries a `| member | what |` table: a feature train
// titled as one feat (#367). Its members are the `#<n>` rows of that table. Each member's
// .ai/repo/reviews/<n>.yaml at the head, where one exists, must say `verdict: merge`; a member
// with none passes, and the output says why: the guarded paths its merge into the train
// changes, which the train's own verdict judges, or none (the train's merge commit names it,
// `Merge #<n> (<branch>) into train/<date>`; R068). A member whose verdict is anything
// else (#303 rode #367 at `changes` with an open P1) refuses the train unless the train's own
// verdict, valid as above, judges that member's content by name:
//
//   members:                        # optional; the train's judgement of members whose own
//     - { pr: 303, verdict: merge, reason: "R-1 and R-2 fixed in the train at 3a840b66" }
//
// A train with no guarded path of its own needs such a verdict only to judge a member.
//
// Exit 0: no guarded path changed, or a valid verdict. Exit 1: refused. Exit 2: usage.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TITLE, TRAIN, TRAIN_BRANCH, trainMembers } from './fail-first.mjs';
import { parseYaml as parse } from './yaml-subset.mjs';

export const REVIEWS_DIR = '.ai/repo/reviews';
export const SCHEMA = 'review-verdict/v1';


/**
 * A changed path matching one of these needs a verdict. A trailing `*` matches any suffix;
 * an entry without one is that file. The first group is the product code where review found
 * defects the suites passed (#139 measurement, calibration and its UI, whose MEASURE adapter
 * src/js/ui/measure.js is composed of the modules under src/js/ui/measure/ since E002; #140
 * Studio; #149 experiments and findings); the second is what proves a build, a deployment and
 * a release (the build and pack scripts, the deploy stamp and its verifiers, the release
 * scripts and the release rules' tests); the third is what enforces the process rules
 * (project.ci-bounded, project.fail-first, project.review-verdict): the workflows and
 * everything else under .github/, the three programs with their parser, and their tests.
 */
export const GUARDED = [
  'src/js/audio/*',
  'src/js/analysis/*',
  'src/js/experiments/*',
  'src/js/studio/*',
  'src/js/synth/*',
  'src/js/measurement/*',
  'src/js/calibration/*',
  'src/js/core/storage*',
  'src/js/core/safety*',
  'src/js/ui/measure.js',
  'src/js/ui/measure/*',
  'src/js/ui/experiments.js',
  'src/js/ui/findings.js',

  'scripts/release-*',
  'scripts/build*',
  'scripts/pack-single-file.mjs',
  'scripts/stamp-build.mjs',
  'scripts/verify-deploy.mjs',
  'scripts/verify-dist.mjs',
  'tests/unit/release-*',
  'tests/unit/version-authority.test.mjs',
  'tests/browser/live-smoke.cjs',

  '.github/*',
  'scripts/review-verdict.mjs',
  'scripts/fail-first.mjs',
  'scripts/ci-workflow-rules.mjs',
  'scripts/yaml-subset.mjs',
  'tests/unit/review-verdict.test.mjs',
  'tests/unit/fail-first.test.mjs',
  'tests/unit/ci-workflows.test.mjs',
  'tests/unit/ci-knowledge-job.test.mjs',
  'tests/unit/ci-main-browser-gate.test.mjs',
  'tests/unit/ci-install.test.mjs',
  'tests/unit/yaml-subset.test.mjs',
  'tests/unit/base-rule.test.mjs',
  'tests/unit/fixtures/git-repo.mjs',
];

const SEVERITIES = ['P0', 'P1', 'P2', 'P3'];
const BLOCKING = new Set(['P0', 'P1']);
const STATUSES = ['open', 'closed'];

export function isGuarded(file, guarded = GUARDED) {
  return guarded.some((g) => (g.endsWith('*') ? file.startsWith(g.slice(0, -1)) : file === g));
}

/**
 * The GUARDED list a copy of this program declares, read from its source: the string literals
 * of `export const GUARDED = [...]`, line comments dropped. null when there is no such list.
 */
export function guardedOf(source) {
  const m = /^export const GUARDED = \[([\s\S]*?)^\];/m.exec(String(source));
  if (!m) return null;
  const list = [...m[1].replace(/\/\/[^\n]*/g, '').matchAll(/'([^'\\\n]*)'/g)].map((x) => x[1]);
  return list.length ? list : null;
}

/** The GUARDED list of the copy of this program at <ref>; null when there is none to read. */
export function guardedAt(repo, ref) {
  const r = spawnSync('git', ['-C', repo, 'show', `${ref}:scripts/review-verdict.mjs`],
    { encoding: 'utf8', maxBuffer: 1 << 26 });
  return r.status === 0 ? guardedOf(r.stdout) : null;
}

/**
 * The guarded list a run judges with (R074): the base's copy's, the one CI runs, read from
 * <base> when given and from <baseBranch> otherwise; this copy's own with `ownList`, or when the
 * base has no readable list. `runsAs` names the ref whose copy this is when
 * .github/scripts/base-rule.sh runs it (REVIEW_VERDICT_RUNS_AS, R075): this copy IS the base's,
 * so its own list judges, whatever <baseBranch> says. In the merge queue <baseBranch> is HEAD^1
 * (main plus the pull requests ahead), whose list is not the one of the copy that runs.
 * `note` says which, for stderr.
 */
export function judgingList(repo, { base, baseBranch = 'origin/main', ownList = false,
  runsAs = '' } = {}) {
  if (runsAs && !ownList) {
    return { guarded: GUARDED, ref: null, note: `review-verdict: guarded list of ${runsAs}'s`
      + ' scripts/review-verdict.mjs, the copy that runs (.github/scripts/base-rule.sh)' };
  }
  const ref = base || baseBranch || 'origin/main';
  const baseList = ownList ? null : guardedAt(repo, ref);
  if (!baseList) {
    return { guarded: GUARDED, ref: null, note: 'review-verdict: guarded list of this copy of'
      + ` the program (${ownList ? '--own-list' : `${ref} has no readable copy`})` };
  }
  const differs = baseList.join('\n') !== GUARDED.join('\n');
  return { guarded: baseList, ref, note: `review-verdict: guarded list of ${ref}:scripts/`
    + `review-verdict.mjs, the copy CI runs${differs
      ? ' (it differs from this copy\'s; --own-list uses this copy\'s)' : ''}` };
}

/**
 * The ref whose copy this is, as judgingList's `runsAs`, read from the environment (R077,
 * review of #705 F5). .github/scripts/base-rule.sh sets REVIEW_VERDICT_RUNS_AS together with
 * REVIEW_VERDICT_BASE_COPY, the directory it extracted the base's scripts/ into, and the name
 * is honoured only when this copy (`self`, its real path) lies inside that directory. Exported
 * in a plain shell, the name alone would make `--content` judge with this copy's list and print
 * a digest CI refuses; it is then ignored and `note` says so, for stderr.
 *   runsAsOf(env, self) -> { runsAs: string, note: string | null }
 */
export function runsAsOf(env, self) {
  const name = env.REVIEW_VERDICT_RUNS_AS || '';
  if (!name) return { runsAs: '', note: null };
  const real = (p) => { try { return realpathSync(p); } catch { return null; } };
  const copy = env.REVIEW_VERDICT_BASE_COPY ? real(env.REVIEW_VERDICT_BASE_COPY) : null;
  const me = real(self);
  if (copy && me && me.startsWith(`${copy}${path.sep}`)) return { runsAs: name, note: null };
  return { runsAs: '', note: `review-verdict: REVIEW_VERDICT_RUNS_AS (${name}) ignored: this`
    + ` copy (${me || self}) is not one .github/scripts/base-rule.sh extracted`
    + ' (REVIEW_VERDICT_BASE_COPY)' };
}

function git(repo, args) {
  const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) {
    throw new Error(`git ${args.join(' ')}: ${(r.stderr || '').trim() || `exit ${r.status}`}`);
  }
  return r.stdout.trim();
}

/**
 * What <head> changes against <base>: one { path, mode, blob, status } per path, sorted by
 * path. Read with -z, so a name with non-ASCII characters, a quote or a newline is itself.
 * A deleted path has mode 000000 and an all-zero blob.
 */
export function changedPaths(repo, base, head) {
  const fields = git(repo, ['diff', '--raw', '-z', '--no-renames', '--no-abbrev', base, head])
    .split('\0');
  const out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const m = /^:\d+ (\d+) [0-9a-f]+ ([0-9a-f]+) ([A-Z])/.exec(fields[i]);
    if (!m) throw new Error(`git diff --raw: cannot read ${JSON.stringify(fields[i])}`);
    out.push({ path: fields[i + 1], mode: m[1], blob: m[2], status: m[3] });
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/**
 * The digest a verdict records: SHA-256 over the guarded changed paths, each as
 * "<mode> <blob> <path>\0" at the head, guarded by `guarded` (this copy's GUARDED unless
 * given). Returns the digest and the paths it covers.
 */
export function reviewedContent(repo, base, head, guarded = GUARDED) {
  const bound = changedPaths(repo, base, head).filter((c) => isGuarded(c.path, guarded));
  const hash = createHash('sha256');
  for (const c of bound) hash.update(`${c.mode} ${c.blob} ${c.path}\0`);
  return { content: hash.digest('hex'), paths: bound.map((c) => c.path) };
}

/** The problems of a parsed verdict for this PR and content; [] when it allows the merge. */
export function verdictProblems(doc, { pr, content }) {
  const problems = [];
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
    return ['the verdict file is not a YAML mapping'];
  }
  if (doc.schema !== SCHEMA) {
    problems.push(`schema is ${JSON.stringify(doc.schema)}, not ${SCHEMA}`);
  }
  if (Number(doc.pr) !== Number(pr)) problems.push(`pr is ${JSON.stringify(doc.pr)}, not ${pr}`);
  if (typeof doc.reviewer !== 'string' || !doc.reviewer.trim()) {
    problems.push('reviewer (the reviewing session) is missing');
  }
  if (doc.verdict !== 'merge') {
    problems.push(`verdict is ${JSON.stringify(doc.verdict)}, not merge`);
  }
  if (typeof doc.content !== 'string' || !/^[0-9a-f]{64}$/.test(doc.content)) {
    problems.push('content (the SHA-256 of the reviewed change, from --content) is missing');
  } else if (doc.content !== content) {
    problems.push(`the verdict is for content ${doc.content}, the pull request's is ${content}:`
      + ' the change moved after the review');
  }
  if (!Array.isArray(doc.findings)) {
    problems.push('findings must be a list ([] when the review found nothing)');
  } else {
    doc.findings.forEach((f, i) => {
      const id = f && typeof f === 'object' && f.id ? String(f.id) : `#${i + 1}`;
      if (!f || typeof f !== 'object') {
        problems.push(`finding ${id} is not a mapping`);
        return;
      }
      if (!SEVERITIES.includes(f.severity)) {
        problems.push(`finding ${id}: severity ${JSON.stringify(f.severity)} is not one of`
          + ` ${SEVERITIES.join(', ')}`);
      }
      if (!STATUSES.includes(f.status)) {
        problems.push(`finding ${id}: status ${JSON.stringify(f.status)} is not open or closed`);
      }
      // An unreadable severity or status is a problem above, so nothing unknown passes.
      if (BLOCKING.has(f.severity) && f.status === 'open') {
        problems.push(`finding ${id} (${f.severity}) is open`);
      }
    });
  }
  if (doc.members !== undefined) {
    if (!Array.isArray(doc.members)) {
      problems.push('members must be a list of { pr, verdict, reason }: the train\'s judgement of'
        + ' members whose own verdict is not merge');
    } else {
      doc.members.forEach((m, i) => {
        const at = `members entry ${i + 1}`;
        if (!m || typeof m !== 'object' || Array.isArray(m)) {
          problems.push(`${at} is not a mapping`);
          return;
        }
        if (!/^\d+$/.test(String(m.pr))) {
          problems.push(`${at}: pr ${JSON.stringify(m.pr)} is not a pull request number`);
        }
        if (typeof m.verdict !== 'string' || !m.verdict.trim()) {
          problems.push(`${at}: verdict (the train reviewer's, on the member's content)`
            + ' is missing');
        }
        if (typeof m.reason !== 'string' || !m.reason.trim()) {
          problems.push(`${at}: reason (what of the member was judged, at which head) is missing`);
        }
      });
    }
  }
  return problems;
}

/**
 * The train a pull request is, or null: { by, members }, where `by` says how it is known (its
 * head branch, its title, or the member table of its body) and `members` are the pull request
 * numbers of the table's `#<n>` rows (a row that is not one is fail-first's to refuse).
 */
export function trainOf({ title = '', body = '', headBranch = '' } = {}) {
  const t = String(title || '').trim();
  const branch = String(headBranch || '').trim();
  const rows = trainMembers(body);
  let by = null;
  if (TRAIN_BRANCH.test(branch)) by = `branch ${branch}`;
  else if (!TITLE.test(t) && TRAIN.test(t)) by = 'title';
  else if (rows !== null) by = 'member table';
  if (!by) return null;
  const members = [...new Set((rows || []).map((r) => /^#(\d+)$/.exec(r.member))
    .filter(Boolean).map((m) => Number(m[1])))];
  return { by, members, table: rows !== null };
}

/** Whether <a> is an ancestor of <b> (or the same commit); false when either is unknown. */
function isAncestor(repo, a, b) {
  return spawnSync('git', ['-C', repo, 'merge-base', '--is-ancestor', a, b]).status === 0;
}

/**
 * Where the train's own history starts (review R1 of #696). In CI, HEAD is GitHub's merge of
 * the pull request onto its base (the pull_request merge ref, or the merge queue's merge,
 * "Merge pull request #<pr> from ..."): its first parent is the base side, so the train's own
 * merges are under its second parent. The pull request's head (`headRefOid`, which the CI
 * step reads with `gh pr view`) is taken when HEAD contains it. Otherwise a merge HEAD is
 * walked from its second parent when its subject names this pull request, or names no pull
 * request and its first parent is in the base ("Merge <sha> into <sha>"); a merge naming
 * another number is the train's own merge of that member (a one-member train off the base),
 * and HEAD is walked as it is.
 */
export function trainTip(repo, { headSha, baseSha, pr, headRefOid }) {
  const oid = String(headRefOid || '').trim();
  if (/^[0-9a-f]{40}$/.test(oid) && isAncestor(repo, oid, headSha)) return oid;
  const parents = git(repo, ['rev-list', '--parents', '-n', '1', headSha]).split(' ').slice(1);
  if (parents.length !== 2) return headSha;
  const subject = git(repo, ['log', '-1', '--format=%s', headSha]);
  const names = /^Merge (?:pull request )?#(\d+)\b/.exec(subject);
  if (names) return Number(names[1]) === Number(pr) ? parents[1] : headSha;
  return isAncestor(repo, parents[0], baseSha) ? parents[1] : headSha;
}

/**
 * The guarded paths each train member brought (R068), from the train's own merge commits:
 * those on its first-parent history (from trainTip) since the base whose subject names a
 * member, "Merge #691 (ci/x) into train/..." (merge-train skill, step 6) or GitHub's "Merge
 * pull request #691 from ...". Each merge is compared with its first parent and kept to the
 * train's guarded paths, so what a member's branch took from main is not counted; a member
 * merged twice keeps what both merges brought. A member no merge names is absent from the
 * map (which guarded path came from it is not known), and so is any number not a member.
 * @returns {Map<number, string[]>}
 */
export function memberGuardedPaths(repo, baseSha, headSha, members, guarded) {
  const want = new Set(members);
  const inTrain = new Set(guarded);
  const out = new Map();
  const log = git(repo, ['log', '--first-parent', '--merges', '--format=%H %P%x09%s',
    `${baseSha}..${headSha}`]);
  for (const line of log ? log.split('\n') : []) {
    const [shas, subject = ''] = line.split('\t');
    const [sha, first] = shas.split(' ');
    const m = /^Merge (?:pull request )?#(\d+)\b/.exec(subject);
    if (!m || !want.has(Number(m[1]))) continue;
    const n = Number(m[1]);
    const paths = new Set(out.get(n) || []);
    for (const c of changedPaths(repo, first, sha)) if (inTrain.has(c.path)) paths.add(c.path);
    out.set(n, [...paths].sort());
  }
  return out;
}

/** A member's own verdict at the head: { n, verdict } (null verdict: no file) or { n, bad }. */
function memberVerdict(repo, headSha, n) {
  const show = spawnSync('git', ['-C', repo, 'show', `${headSha}:${REVIEWS_DIR}/${n}.yaml`],
    { encoding: 'utf8' });
  if (show.status !== 0) return { n, verdict: null };
  try {
    const doc = parse(show.stdout);
    const v = doc && typeof doc === 'object' && !Array.isArray(doc) ? doc.verdict : undefined;
    return { n, verdict: v };
  } catch (e) {
    return { n, bad: `its own verdict file is not valid YAML (${e.message})` };
  }
}

/**
 * @returns {{ status: 'not-required'|'accepted'|'refused', lines: string[] }}
 */
export function reviewVerdict({ repo, pr, head = 'HEAD', base, baseBranch = 'origin/main',
  title, body, headBranch, headRefOid, guarded: list = GUARDED }) {
  const lines = [];
  const say = (s) => lines.push(s);
  const headSha = git(repo, ['rev-parse', '--verify', `${head}^{commit}`]);
  const baseSha = base ? git(repo, ['rev-parse', '--verify', `${base}^{commit}`])
    : git(repo, ['merge-base', baseBranch, headSha]);
  say(`review-verdict: PR ${pr}, head ${headSha.slice(0, 12)}, merge base ${baseSha.slice(0, 12)}`);

  const changed = changedPaths(repo, baseSha, headSha).map((c) => c.path);
  const guarded = changed.filter((p) => isGuarded(p, list));

  // A train's members, each by its own verdict at the head; `unmet` are those not on merge.
  // A member without one is judged by the train's verdict when its merge into the train
  // changes a guarded path, and needs none when it changes none (R068: the reason said "it
  // changed no guarded path" of every such member, of #682 too, which changed a workflow).
  // A member no merge commit names is judged by the train's verdict whenever the train
  // changes a guarded path, since which of them came from it is not known.
  const train = trainOf({ title, body, headBranch });
  const unmet = [];
  if (train) {
    const members = train.members.filter((n) => n !== Number(pr));
    const own = guarded.length
      ? memberGuardedPaths(repo, baseSha, trainTip(repo, { headSha, baseSha, pr, headRefOid }),
        members, guarded) : new Map();
    say(`review-verdict: a train (${train.by}) of ${members.length} member(s)`
      + `${train.table ? '' : ' (its body has no `| member | what |` table)'};`
      + ' their own verdicts at the head:');
    for (const n of members) {
      const m = memberVerdict(repo, headSha, n);
      if (m.bad) {
        say(`  member #${n}: ${m.bad}`);
        unmet.push({ n, why: m.bad, own: m.bad });
      } else if (m.verdict === null) {
        const mine = own.get(n);
        if (!guarded.length) {
          say(`  member #${n}: no verdict of its own, and none needed: the train changes no`
            + ' guarded path');
        } else if (mine && mine.length) {
          say(`  member #${n}: no verdict of its own; judged by the train's verdict: its merge`
            + ` into the train changes ${mine.length} guarded path(s): ${mine.join(', ')}`);
        } else if (mine) {
          say(`  member #${n}: no verdict of its own, and none needed: its merge into the train`
            + ' changes no guarded path');
        } else {
          say(`  member #${n}: no verdict of its own; judged by the train's verdict, which covers`
            + ` the ${guarded.length} guarded path(s) the train changes (no merge commit of the`
            + ` train names #${n}, so its own share is not known)`);
        }
      } else if (m.verdict === 'merge') {
        say(`  member #${n}: its own verdict is merge`);
      } else {
        const own = `its own verdict is ${JSON.stringify(m.verdict)}`;
        say(`  member #${n}: ${own}, not merge`);
        unmet.push({ n, why: `${own}, not merge`, own });
      }
    }
  }

  if (!guarded.length && !unmet.length) {
    say(`review-verdict: none of the ${changed.length} changed path(s) is guarded;`
      + ' no verdict needed');
    return { status: 'not-required', lines };
  }
  if (guarded.length) {
    say(`review-verdict: ${guarded.length} guarded path(s) changed:`);
    for (const f of guarded.slice(0, 20)) say(`  ${f}`);
    if (guarded.length > 20) say(`  ... and ${guarded.length - 20} more`);
  } else {
    say(`review-verdict: none of the ${changed.length} changed path(s) is guarded, and`
      + ` ${unmet.length} member(s) need the train's verdict to judge them`);
  }

  const howToJudge = (members) => {
    say('review-verdict: a member whose own verdict is not merge rides only when the train\'s'
      + ' reviewer judges its content and records that in the train\'s verdict:');
    say('  members:');
    for (const u of members) {
      say(`    - { pr: ${u.n}, verdict: merge, reason: "<what was judged, at which head>" }`);
    }
    say('review-verdict: or the member leaves the train (.ai/repo/skills/merge-train/SKILL.md)');
  };
  const { content, paths } = reviewedContent(repo, baseSha, headSha, list);
  const file = `${REVIEWS_DIR}/${pr}.yaml`;
  const show = spawnSync('git', ['-C', repo, 'show', `${headSha}:${file}`], { encoding: 'utf8' });
  if (show.status !== 0) {
    say(`review-verdict: REFUSED: ${file} is not in the head commit`);
    say(`review-verdict: an independent reviewer records it with \`content: ${content}\``
      + ` (${paths.length} guarded path(s); schema in scripts/review-verdict.mjs)`);
    for (const u of unmet) say(`review-verdict: REFUSED: train member #${u.n}: ${u.why}`);
    if (unmet.length) howToJudge(unmet);
    return { status: 'refused', lines, content };
  }
  let doc;
  try {
    doc = parse(show.stdout);
  } catch (e) {
    say(`review-verdict: REFUSED: ${file} is not valid YAML: ${e.message}`);
    return { status: 'refused', lines, content };
  }
  const problems = verdictProblems(doc, { pr, content });
  if (problems.length) {
    say(`review-verdict: REFUSED: ${file}:`);
    for (const p of problems) say(`  - ${p}`);
    return { status: 'refused', lines, content };
  }
  const refused = [];
  for (const u of unmet) {
    const judged = (doc.members || []).find((m) => Number(m.pr) === u.n);
    if (judged && judged.verdict === 'merge') {
      say(`review-verdict: member #${u.n}: ${u.own}; judged merge by this train's verdict:`
        + ` ${judged.reason.trim()}`);
    } else {
      say(`review-verdict: REFUSED: train member #${u.n}: ${u.why}, and ${file}`
        + (judged ? ` judges it ${JSON.stringify(judged.verdict)}, not merge`
          : ' does not judge it under members:'));
      refused.push(u);
    }
  }
  if (refused.length) {
    howToJudge(refused);
    return { status: 'refused', lines, content };
  }
  const n = doc.findings.length;
  say(`review-verdict: accepted: verdict merge by ${doc.reviewer.trim()} for content ${content}`
    + ` (${paths.length} guarded path(s)); ${n} finding(s), no open P0 or P1`
    + (train ? '; every train member\'s own verdict is merge or judged here' : ''));
  return { status: 'accepted', lines, content };
}

function usage(message) {
  if (message) console.error(`review-verdict: ${message}`);
  console.error('usage: node scripts/review-verdict.mjs (--pr <number> [--pr-json <file>]'
    + ' | --content [--list]) [--own-list] [--repo <dir>] [--head <ref>]'
    + ' [--base <ref> | --base-branch <ref>]');
  process.exit(2);
}

// (real paths: started through a symlink, the program must still know it is the one run,
// or it would do nothing and exit 0)
const isMain = process.argv[1] && existsSync(process.argv[1])
  && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  const opts = { repo: process.cwd() };
  let contentOnly = false;
  let list = false;
  let ownList = false;
  const argv = process.argv.slice(2);
  const value = (flag) => {
    const v = argv.shift();
    if (v === undefined) usage(`${flag} needs a value`);
    return v;
  };
  while (argv.length) {
    const a = argv.shift();
    if (a === '--pr') opts.pr = value(a);
    else if (a === '--content') contentOnly = true;
    else if (a === '--list') list = true;
    else if (a === '--own-list') ownList = true;
    else if (a === '--repo') opts.repo = path.resolve(value(a));
    else if (a === '--head') opts.head = value(a);
    else if (a === '--base') opts.base = value(a);
    else if (a === '--base-branch') opts.baseBranch = value(a);
    else if (a === '--pr-json') opts.prJson = value(a);
    else usage(`unknown argument ${a}`);
  }
  try {
    // The CI step names the file in the environment, so that the base branch's copy of this
    // program, whatever arguments it knows, is called with the same command line.
    const prJson = opts.prJson || process.env.PR_JSON;
    if (prJson) {
      const prDoc = JSON.parse(readFileSync(prJson, 'utf8'));
      opts.title = prDoc.title;
      opts.body = prDoc.body;
      if (typeof prDoc.headRefName === 'string') opts.headBranch = prDoc.headRefName;
      if (typeof prDoc.headRefOid === 'string') opts.headRefOid = prDoc.headRefOid;
    }
    // CI judges with the base branch's copy of this program, so its list is the one that
    // counts, in both modes (R074; #696 R9); stderr says which list was used.
    // base-rule.sh names the ref whose copy runs (R075), so the list judging a merge-queue
    // run is that copy's and not the one at --base-branch (HEAD^1 there).
    // ... and only when base-rule.sh extracted this copy (R077): the name alone, exported in
    // a shell, is ignored with a line saying so.
    const as = runsAsOf(process.env, fileURLToPath(import.meta.url));
    if (as.note) console.error(as.note);
    const judging = judgingList(opts.repo, { base: opts.base, baseBranch: opts.baseBranch,
      ownList, runsAs: as.runsAs });
    console.error(judging.note);
    if (contentOnly) {
      const head = git(opts.repo, ['rev-parse', '--verify', `${opts.head || 'HEAD'}^{commit}`]);
      const base = opts.base ? git(opts.repo, ['rev-parse', '--verify', `${opts.base}^{commit}`])
        : git(opts.repo, ['merge-base', opts.baseBranch || 'origin/main', head]);
      const { content, paths } = reviewedContent(opts.repo, base, head, judging.guarded);
      console.log(content);
      if (list) for (const p of paths) console.log(`  ${p}`);
      process.exit(0);
    }
    if (!/^\d+$/.test(String(opts.pr || ''))) usage('--pr <number> is required');
    const result = reviewVerdict({ ...opts, guarded: judging.guarded });
    for (const l of result.lines) console.log(l);
    process.exit(result.status === 'refused' ? 1 : 0);
  } catch (e) {
    console.error(`review-verdict: ${e.message}`);
    process.exit(1);
  }
}
