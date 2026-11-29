# Troubleshooting

## Coverage report not found

```text
No coverage report found (looked for coverage/lcov.info, ...).
```

Run the tests with coverage and make the runner write lcov or Cobertura:

- Vitest: `coverage.reporter: ['lcov']`, then `vitest run --coverage`.
- Jest: `coverageReporters: ['lcov']`, then `jest --coverage`.

Or pass the path explicitly with `--coverage <path>`.

## Coverage report is stale

The CLI compares report and source modification times. Re-run the tests, or pass
`--allow-stale` if you know the report matches the source.

## A new file is not measured

Only files present in the coverage report are measured. A changed file absent from
the report is skipped, not failed. Make the coverage run include all source files,
including untested ones, so they appear with zero hits:

- Vitest: `coverage.include: ['src/**/*.{ts,tsx}']`
- Jest: `collectCoverageFrom: ['src/**/*.{js,ts,tsx}']`

DiffCov cannot tell whether an absent file was excluded on purpose or by mistake;
the coverage configuration is the source of truth.

## No remote-tracking refs

Lint falls back to `--base all` and prints a warning. Coverage needs a remote or an
explicit base:

```bash
diff-cov --base <ref>
```

## Base ref not found / shallow clone

Run `git fetch` locally. In CI, set `fetch-depth: 0` so merge-base history is
available.

## Coverage gate passes but uncommitted changes are ignored

The coverage command defaults to `--scope committed`. Use:

```bash
diff-cov --scope worktree
```

Lint defaults to `worktree`.

## Lint gate passes unexpectedly

DiffCov only sees findings the linter reports. Check:

- the file is not ignored by the linter;
- the extension has a configured parser/plugin;
- the linter is actually running with the expected config;
- the finding is on a changed line.

Run the linter directly for comparison:

```bash
oxlint . --format sarif
eslint . --format json
```

Use `--base all` to remove the diff filter, and `--verbose` to print the effective
settings and base warnings.

## Lint warnings are hidden and do not block

`--severity` filters the report; `--fail-on` only applies to reported findings. If
you hide warnings with `--severity error`, they cannot block even with
`--fail-on warning`. Raise `--severity` or lower `--fail-on` consistently.

## Formatting changed the whole file

Running a formatter before the gate makes every line a change. Keep formatting in
its own commit.

## `--input` fails

- `oxlint` expects SARIF: `oxlint --format sarif`.
- `eslint` expects JSON: `eslint --format json`.
- A missing or invalid report exits `2`.

## CI compares against the wrong base

Use the pull request base SHA:

```bash
--base "${{ github.event.pull_request.base.sha }}"
```

Not `origin/main`, which moves and may not be the PR's actual base. For push
builds, use `github.event.before`.

## Reporter packages

`@diff-cov/vitest` and `@diff-cov/jest` are legacy. For new setups, use the CLI
coverage gate. See [legacy reporters](reporters.md).
