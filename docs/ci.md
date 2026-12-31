# CI guide

This is the single place for CI setup. The same binary runs locally, in a pre-push
hook, and in CI; only the base and scope change.

## Which base and scope to use

| Event                    | Base                                | Scope       | What it checks                                                       |
| ------------------------ | ----------------------------------- | ----------- | -------------------------------------------------------------------- |
| Pre-commit (lint-staged) | —                                   | `staged`    | The index, which is what the next commit contains                    |
| Pre-push (local)         | `stable`                            | `worktree`  | Everything since branching, including uncommitted and untracked work |
| Pull request             | `pull_request.base.sha` or `target` | `committed` | The PR's net change                                                  |
| Push to main             | `github.event.before`               | `committed` | The commits in this push                                             |
| Scheduled lint inventory | `all`                               | —           | Whole repository, report only                                        |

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

## Using `--base target`

Use `--base target` when you want the same command locally, in CI, and across
providers without shell boilerplate:

```bash
diff-cov --base target                         # coverage
diff-cov lint --report-file eslint.json --base target
diff-cov run oxlint --base target
```

It reads the PR/MR target branch from the first set variable among
`GITHUB_BASE_REF`, `CI_MERGE_REQUEST_TARGET_BRANCH_NAME`, `CHANGE_TARGET`,
`MR_TARGET_BRANCH`, `BITBUCKET_PR_DESTINATION_BRANCH`, and
`SYSTEM_PULLREQUEST_TARGETBRANCHNAME`. This fixes the cross-branch case where a
feature branch was cut from one branch but targets another: the diff's base follows
the actual target branch instead of the closest trunk heuristic.

If the target branch is not present locally, the command exits `2` with the
`git fetch` command to run. Locally, with no CI target variable, it falls back to
`stable` and prints a warning in text output, JSON `summary.warning`, and GitHub
Actions stderr. For strict reproducibility in CI, a fixed base SHA is still the
best choice; `target` resolves a branch ref such as `origin/main`, which can move.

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

      - name: Lint report
        run: pnpm exec eslint . --format json --output-file eslint.json || true

      - name: Lint gate
        run: >-
          pnpm exec diff-cov lint --report-file eslint.json
          --base "${{ github.event.pull_request.base.sha }}"
          --scope committed
          --fail-on error
          --github
```

Swap the report producer for Stylelint or oxlint; `lint` detects the schema. The
report step uses `|| true` (or `continue-on-error`) because the linter exits non-zero
when it finds problems in the rest of the repository. DiffCov treats a valid report
as the gate.

If the job does not have a separate lint step, use a preset instead:

```yaml
- name: Lint gate
  run: >-
    pnpm exec diff-cov run eslint
    --base "${{ github.event.pull_request.base.sha }}"
    --scope committed
    --fail-on error
    --github
```

Use `--threshold 100` and `--per-file-threshold 100` for a strict coverage gate.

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
          pnpm exec diff-cov run oxlint
          --base "${{ github.event.before }}"
          --scope committed
          --fail-on error
```

The all-zero `before` is the first push of a new branch; skip it or handle it
explicitly.

For a separate report job, use the same input pattern as the pull request example
(oxlint SARIF requires oxlint 1.63 or newer):

```yaml
- run: pnpm exec oxlint . --format sarif > oxlint.sarif || true
- run: >-
    pnpm exec diff-cov lint --report-file oxlint.sarif
    --base "${{ github.event.before }}"
    --scope committed
    --fail-on error
```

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
      pnpm exec diff-cov run oxlint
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
  - run: pnpm exec oxlint . --format sarif > oxlint.sarif || true
  - run: >-
      pnpm exec diff-cov lint --report-file oxlint.sarif
      --base all
      --fail-on none
      --json > lint-report.json
```

`--fail-on none` is important: the whole repository includes historical findings.
The `run` preset works too: `diff-cov run oxlint --base all --fail-on none --json`.

## Monorepos

- Coverage: run from the package directory (`--cwd packages/app`) to measure only
  that package's files. The report must use paths resolvable from that directory.
- Lint: `run` presets execute at the working directory (`--cwd`, or the invocation
  directory) by default. Pass package paths as positional targets, or use
  `--run-cwd packages/app` for a preset or custom command. `lint` resolves relative
  finding paths from the working directory; use absolute paths in reports generated
  elsewhere.

## Exit codes

Coverage: `0` pass, `1` below threshold, `2` usage/git error, `3` report missing,
stale or unreadable.

Lint: `0` clean or no changed lines, `1` blocking findings, `2` usage/git/report/
spawn/linter execution error. A linter's non-zero findings exit is not propagated.

## No remote

If the repository has no remote, lint with `stable`, `auto`, or `target` (without a
CI target variable) falls back to `all` with a warning. `scope=staged` needs no
remote. Coverage needs a remote-tracking ref or an explicit `--base <ref>`; a CI
`target` branch missing locally exits `2` with a fetch hint.

## Troubleshooting

See [troubleshooting](troubleshooting.md) for missing reports, stale reports,
missing bases, and lint gates that appear to pass unexpectedly.
