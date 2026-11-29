# CI guide

This is the single place for CI setup. The same binary runs locally, in a pre-push
hook, and in CI; only the base and scope change.

## Which base and scope to use

| Event                    | Base                    | Scope       | What it checks                                                       |
| ------------------------ | ----------------------- | ----------- | -------------------------------------------------------------------- |
| Pre-push (local)         | `stable`                | `worktree`  | Everything since branching, including uncommitted and untracked work |
| Pull request             | `pull_request.base.sha` | `committed` | The PR's net change                                                  |
| Push to main             | `github.event.before`   | `committed` | The commits in this push                                             |
| Scheduled lint inventory | `all`                   | —           | Whole repository, report only                                        |

Coverage has no `all` mode. For a scheduled coverage inventory, use the coverage
tool's own report or a separate baseline process; the coverage gate is designed for
a change, not a whole-repository sweep.

## Why the pull request base SHA

Use `github.event.pull_request.base.sha` (GitLab:
`CI_MERGE_REQUEST_DIFF_BASE_SHA`) rather than `origin/main`.

- The SHA is the exact commit the pull request is compared against. It does not
  move when `main` advances or the default branch is renamed.
- `origin/main` is a moving ref. You must fetch it, it can be stale in the runner,
  and it may be the wrong base for a release branch or merge queue.
- A fixed SHA makes reruns and audits reproducible.

`diff-cov` uses merge-base semantics, so the diff is still the branch's own change.
The base SHA is about comparing against the right starting point, not about changing
the diff algorithm.

CI checkouts are shallow by default. Merge-base needs history, so set
`fetch-depth: 0` (or deep enough to include the base commit).

## GitHub Actions: pull request

```yaml
name: quality-gates

on: pull_request

jobs:
  gates:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - uses: pnpm/action-setup@v4
        with:
          version: 10.32.1

      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: pnpm

      - run: pnpm install --frozen-lockfile

      # The coverage gate reads this report.
      - run: pnpm exec vitest run --coverage

      - name: Coverage gate
        run: >-
          pnpm exec diff-cov
          --base "${{ github.event.pull_request.base.sha }}"
          --scope committed
          --threshold 90

      - name: Lint gate
        run: >-
          pnpm exec diff-cov oxlint
          --base "${{ github.event.pull_request.base.sha }}"
          --scope committed
          --fail-on error
          --github
```

Swap `oxlint` for `eslint` if that is your linter. Use `--threshold 100` and
`--per-file-threshold 100` for a strict coverage gate.

The coverage report must include every source file, including untested new files,
or those files are invisible to the gate. See the
[coverage guide](coverage.md#set-up-the-report).

## GitHub Actions: push to main

```yaml
on:
  push:
    branches: [main]

jobs:
  gates:
    if: github.event.before != '0000000000000000000000000000000000000000'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: pnpm/action-setup@v4
        with:
          version: 10.32.1
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm exec vitest run --coverage
      - run: >-
          pnpm exec diff-cov
          --base "${{ github.event.before }}"
          --scope committed
          --threshold 90
      - run: >-
          pnpm exec diff-cov oxlint
          --base "${{ github.event.before }}"
          --scope committed
          --fail-on error
```

The all-zero `before` is the first push of a new branch; skip it or handle it
explicitly.

## GitLab merge request

```yaml
quality-gates:
  variables:
    GIT_DEPTH: '0'
  script:
    - pnpm install --frozen-lockfile
    - pnpm exec vitest run --coverage
    - >-
      pnpm exec diff-cov
      --base "$CI_MERGE_REQUEST_DIFF_BASE_SHA"
      --scope committed
      --threshold 90
    - >-
      pnpm exec diff-cov oxlint
      --base "$CI_MERGE_REQUEST_DIFF_BASE_SHA"
      --scope committed
      --fail-on error
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
```

## Scheduled lint inventory

Use `all` and report-only mode to see the backlog without blocking:

```yaml
on:
  schedule:
    - cron: '0 3 * * 1'

steps:
  - run: >-
      pnpm exec diff-cov oxlint
      --base all
      --fail-on none
      --json > lint-report.json
```

`--fail-on none` is important: the whole repository includes historical findings.

## Monorepos

- Coverage: run from the package directory (`--cwd packages/app`) to measure only
  that package's files. The report must use paths resolvable from that directory.
- Lint: adapters run at the repository root in v0.3.0. Use the linter's own nested
  configuration to scope packages. A package-scoped lint target is future work.

## Exit codes

Coverage: `0` pass, `1` below threshold, `2` usage/git error, `3` report missing,
stale or unreadable.

Lint: `0` clean, `1` blocking findings, `2` usage/git/linter/input error.

## No remote

If the repository has no remote, lint falls back to `all` with a warning. Coverage
needs a remote-tracking ref or an explicit `--base <ref>`.

## Troubleshooting

See [troubleshooting](troubleshooting.md) for missing reports, stale reports,
missing bases, and lint gates that appear to pass unexpectedly.
