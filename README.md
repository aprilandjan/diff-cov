# DiffCov

Diff-scoped quality checks for the lines a git diff adds or modifies.

DiffCov intersects a change with the checks your project already runs. For tests,
it reads the coverage report and fails when changed lines fall below a threshold.
For lint, it runs oxlint or ESLint, keeps only findings that cover changed lines,
and fails on the configured severity. It is built for the commit and push
workflow: a pre-push hook or a CI step.

> Status: early. Vitest 4, Jest 29/30, lcov, Cobertura, oxlint and ESLint are
> supported. The coverage metric is specified in [docs/metric.md](docs/metric.md);
> the lint design is in [RFC 0001](docs/rfc/0001-diff-scoped-lint.md).

## Why not total coverage?

A repository-wide percentage cannot tell you whether the change under review is tested. A large, well-covered codebase barely moves when a new branch is untested. Diff coverage scopes the denominator to the change:

```
changed executable lines covered / changed executable lines measured
```

Only lines added on the head side of the diff count. A modified line is a `-old` / `+new` pair, so its new line is part of the same set. Deleted lines, context lines, comments, type-only declarations, and lines the coverage tool does not instrument are excluded. See [docs/metric.md](docs/metric.md).

## Packages

| Package            | Purpose                                                                                       |
| ------------------ | --------------------------------------------------------------------------------------------- |
| `@diff-cov/core`   | Git diff, coverage parsers, finding intersection, thresholds. No CLI, no runner dependency.   |
| `@diff-cov/cli`    | `diff-cov` binary for pre-push hooks and CI, including the `oxlint` and `eslint` subcommands. |
| `@diff-cov/oxlint` | Oxlint adapter. Runs `oxlint --format sarif` and normalizes findings.                         |
| `@diff-cov/eslint` | ESLint adapter. Runs `eslint --format json` and normalizes findings.                          |
| `@diff-cov/vitest` | Vitest 4 reporter that uses the in-memory coverage map.                                       |
| `@diff-cov/jest`   | Jest 29/30 reporter that uses Jest's in-memory coverage map.                                  |

## Install

```bash
pnpm add -D @diff-cov/cli
pnpm add -D @diff-cov/vitest # optional: Vitest reporter
pnpm add -D @diff-cov/jest # optional: Jest reporter
```

Requires Node.js 20 or newer.

`@diff-cov/cli` includes both lint adapters. The project still needs its own
`oxlint` or `eslint` binary; the adapter resolves `node_modules/.bin/<tool>`,
then the tool on `PATH`, then `npx`.

The CLI installs a `diff-cov` binary. Without installing:

```bash
npx @diff-cov/cli
```

## Quick start: pre-push

Generate a report:

```bash
npx vitest run --coverage
```

Run the check:

```bash
pnpm exec diff-cov
```

Add it to Husky:

```bash
# .husky/pre-push
pnpm exec diff-cov
```

With no arguments it reads `coverage/lcov.info`, uses the `auto` base, and
applies a 90% threshold. `auto` compares against the closest remote-tracking
ancestor, which is what the remote does not have yet.

Exit codes:

| Code | Meaning                                                              |
| ---- | -------------------------------------------------------------------- |
| `0`  | Passed, or no measurable changed lines                               |
| `1`  | Below the threshold                                                  |
| `2`  | Configuration, usage, or git error                                   |
| `3`  | Coverage report missing, unreadable, or older than the changed files |

`--advisory` (or `advisory: true`) still reports a threshold failure, but exits
`0`. Use it in a pre-commit hook while the gate is being rolled out; keep the
blocking check in CI or pre-push.

## Diff-scoped lint

Run the linter over the whole project, but report only findings whose range
covers a line the change adds or modifies.

```bash
diff-cov oxlint --base stable --scope worktree --fail-on error
diff-cov eslint --base stable --scope worktree --fail-on error
```

Local pre-push uses `--scope worktree` (committed, staged, unstaged and untracked
changes). CI uses `--scope committed` with the pull request base SHA:

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0
- run: pnpm exec diff-cov oxlint \
    --base "${{ github.event.pull_request.base.sha }}" \
    --scope committed \
    --fail-on error \
    --github
```

`--severity` controls what is printed (`warning` by default). `--fail-on`
controls the exit code (`error` by default; `warning` or `none` are also valid).
`--base all` skips the diff filter; it still respects `--fail-on`.

`--input <path>` reads an existing SARIF or ESLint JSON report instead of
spawning the linter. This is the escape hatch for sharded CI jobs.

Exit codes: `0` clean, `1` blocking findings, `2` usage or linter error. See
[RFC 0001](docs/rfc/0001-diff-scoped-lint.md) for the full semantics.

## Base modes

`auto` is the default.

| Mode            | Question                                       | Implementation                                                             |
| --------------- | ---------------------------------------------- | -------------------------------------------------------------------------- |
| `--base auto`   | What does the remote not have?                 | The remote-tracking ref with the closest merge-base                        |
| `--base stable` | What did this branch change relative to trunk? | The closest trunk (`main`, `master`, `develop`, `release/*`) by merge-base |
| `--base <ref>`  | What did I change relative to this ref?        | `merge-base(ref, HEAD)`                                                    |

All three use merge-base semantics. The resolved base is printed. Run
`git fetch` if the base ref is missing; DiffCov never fetches from a hook.

The coverage command defaults to `auto`. The lint subcommands default to
`stable`, because "this change" means the branch since it diverged from trunk,
not just the commits the remote does not have yet.

## Vitest 4 reporter

```ts
// vitest.config.ts
import { defineConfig } from 'vitest/config'
import DiffCovReporter from '@diff-cov/vitest'

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      reporter: ['lcov'],
    },
    reporters: ['default', new DiffCovReporter()],
  },
})
```

The reporter reads the in-memory coverage map, not the lcov file. That matters because Vitest has no public hook that runs after coverage files are written, and the map is the only reliable source at that point.

It diffs the **worktree** against the base: committed, staged, unstaged, and untracked files all count. This is the development-time view, before a commit exists.

The reporter is report-only by default. To enforce the threshold:

```ts
new DiffCovReporter({ threshold: 90, failOnError: true })
```

The string form also works; Vitest loads and instantiates the reporter:

```ts
reporters: ['default', ['@diff-cov/vitest', { threshold: 90, failOnError: true }]]
```

## Jest reporter

```js
// jest.config.js
module.exports = {
  collectCoverageFrom: ['src/**/*.{js,ts,tsx}'],
  reporters: ['default', ['@diff-cov/jest', { threshold: 90, failOnError: true }]],
}
```

Jest instantiates the reporter from the package name, so there is no `new` in the
config. It reads `results.coverageMap`, not an lcov file. `collectCoverageFrom`
makes untested files appear with zero hits.

It is report-only by default. `failOnError: true` sets a non-zero exit code when
the threshold fails. Supports Jest 29 and 30.

## Configuration

No config is required. The defaults are:

- report: `coverage/lcov.info`
- base: `auto`
- threshold: 90

Optional config lives in `diff-cov.config.mjs`, `diff-cov.config.js`,
`diff-cov.config.cjs`, or `package.json#diffCov`:

```js
export default {
  base: 'auto',
  coverage: ['coverage/lcov.info'],
  threshold: 90,
  perFileThreshold: 0,
  advisory: false,
  allowStale: false,
}
```

When the CLI runs from a subdirectory, only files under that directory are
measured. In a monorepo, `cd packages/app && npx diff-cov` checks that package,
not its siblings. The reporter uses the Vitest project root the same way.

### The coverage report is the source of truth

Only files present in the coverage report are measured. A changed file that is
absent from the report is skipped (`not in coverage report`) and does not affect
the threshold. A file that **is** in the report but whose changed lines have zero
hits still counts as uncovered.

This means an untested new file is invisible unless the coverage run includes
it. With Vitest, set `coverage.include` to the source globs so untested files are
emitted with zero hits:

```ts
coverage: {
  provider: 'v8',
  include: ['src/**/*.{ts,tsx}'],
  reporter: ['lcov'],
}
```

## Report

```text
Diff coverage 87.5% (28/32)  FAIL
Threshold: 90% total
Base: origin/main (merge-base 4f2a1c9, 3 commit(s) behind)
Scope: committed · coverage coverage/lcov.info

src/features/cart/total.ts
  12/14  85.7%  missing 42, 57

src/api/client.ts
  8/8  100.0%

2 file(s) · 32 measured line(s) · 28 covered · 4 uncovered · 3 uninstrumented
```

`--json` prints the same model as JSON. `--report <path>` writes it to a file.

## Limitations

- Vitest 4 and Jest 29/30 reporters. Jest 28 and older are not supported.
- Line coverage only. Branch coverage of changed lines is a separate metric.
- Multi-line statements are attributed to their opening line by the coverage tool. A change that only touches a continuation line may be counted as uninstrumented.
- The coverage report must refer to the same source revision as the diff. The CLI checks report freshness; the reporter always uses the in-memory map.
- A changed file absent from the report is skipped, not failed. Configure the coverage run to include it if you want it measured.
- Generated bundles and source maps are not resolved. Vitest's built-in providers report source paths, which is what DiffCov expects.
- Lint findings are matched by source range. A finding that starts outside the changed lines but spans them is still reported; a problem caused by a change elsewhere (a renamed export, a changed signature) is not.
- Formatting a file makes every line a change. Keep formatter runs in their own commit.
- Lint does not auto-fix. `--fix` rewrites the worktree and invalidates the diff.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, checks, hooks, and the
changeset policy.

## License

MIT
