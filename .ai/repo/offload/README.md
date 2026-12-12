---
schema: context/v1
id: ai.repo.offload
kind: context
title: Offload
description: The machine oscilla's build may run on instead of this Mac; `majordomus offload` reads derive.yaml, and no script carries a host address.
status: active
scope: subtree
providers: ["*"]
audience: [human, agent]
composition: extend
order: 100
---

# Offload

`derive.yaml` names the machine that may rebuild oscilla's `dist/index.html` for a session, its
free-space minimum, the queue every waiter on it joins (shared with every other repository's
offloads to that host), and the paths there. `majordomus offload probe` measures it;
`majordomus offload derive <worktree>` sends the worktree's commits as a git bundle, runs
`remote.derive` there in its turn and brings back the tracked files it changed, staged. Only
tracked files travel.

The job is `scripts/offload/derive.sh`: `npm ci`, `npm run build`, `npm run verify-dist`. It
first loads `scripts/offload/host-env.sh`, because an ssh command reads no shell profile: that
file puts the asdf shims on the path and picks the host's newest Node 22, the version CI builds
with. The unit suite and `build:check` stay CI's.

A branch made before this declaration has no `scripts/offload/derive.sh`; merge `main` into it
first, or stage the three scripts from `main` (`git checkout origin/main -- scripts/offload`)
so they travel with the snapshot.

A host needs ssh without a prompt, a checkout of oscilla at `remote.checkout` whose `origin`
it can fetch, and Node 22 with npm. On 2026-12-08 lundra had the tools and GitHub access but no
checkout (`host-tools.txt`, `checkout missing`): until `git clone git@github.com:korczis/oscilla.git
~/dev/oscilla` is run there once, `offload probe` names lundra and `offload derive` fails when
it enters the checkout.

`host-tools.txt` is what `scripts/offload/tools.sh` found on the host when it was recorded; every
job prints the same list at the top of its log.
