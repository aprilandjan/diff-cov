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

With `--base target`, a missing target branch exits `2` with the exact `git fetch`
command to run. No CI target variable locally falls back to `stable` with a warning.
The target branch must exist under a remote-tracking ref or as a local branch; the
mode works in a shallow clone when the target ref and merge-base are present.
Check the provider's variable names if detection fails: `GITHUB_BASE_REF`,
`CI_MERGE_REQUEST_TARGET_BRANCH_NAME`, `CHANGE_TARGET`, `MR_TARGET_BRANCH`,
`BITBUCKET_PR_DESTINATION_BRANCH`, or `SYSTEM_PULLREQUEST_TARGETBRANCHNAME`.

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
- the report is the one the gate read (`--verbose` prints the source);
- the finding is on a changed line, or for preset aggregate rules the metric
  worsened compared with the base.

Run the linter directly for comparison:

```bash
pnpm exec oxlint . --format sarif
pnpm exec eslint . --format json
pnpm exec stylelint "**/*.css" --formatter json
```

Use `--base all` to remove the diff filter, and `--verbose` to print the effective
settings, the report source and the command exit code.

Preset runs enable worsen-only filtering for aggregate rules by default. An
unchanged or improved aggregate finding (for example `max-lines` in an oversized
file) is suppressed and counted in the summary. Use `--no-worsen-only` to see the
legacy line-intersection result, or `worsenOnly` in the config to choose rules.
If the base scan warns that it failed, the head findings are kept; run with
`--verbose` to see the base command.

## Lint warnings are hidden and do not block

`--severity` filters the report; `--fail-on` only applies to reported findings. If
you hide warnings with `--severity error`, they cannot block even with
`--fail-on warning`. Raise `--severity` or lower `--fail-on` consistently.

## Formatting changed the whole file

Running a formatter before the gate makes every line a change. Keep formatting in
its own commit.

## lint-staged runs but nothing is reported

Use `--scope staged`. It compares `HEAD` with the index and ignores unstaged edits.
lint-staged appends staged paths to the command; DiffCov passes them to the linter as
targets.

```json
{
  "lint-staged": {
    "*.{ts,tsx}": "diff-cov run eslint --scope staged --fail-on error"
  }
}
```

A finding still has to be on a staged line. Staging a file and then editing it again
leaves the later edit outside the diff.

## `lint` cannot detect the report

`lint` detects the schema from the content. Accepted shapes:

- ESLint JSON: an array of results with `filePath` and `messages`
  (`eslint --format json`);
- Stylelint JSON: an array of results with `source` and `warnings` or `parseErrors`
  (`stylelint --formatter json`, written to stderr; use `--output-file` or `2>`);
- SARIF: an object with `version` and `runs` (`oxlint --format sarif`);
- an empty array: valid, no findings.

A missing, empty, invalid or undetectable report exits `2` and prints the accepted
shapes. Check that the file actually contains the report and not a wrapper object
or human-readable text.

## `run` says the report file was not updated

`--report-file` was already present before the command ran and was not rewritten.
DiffCov rejects it so an old report cannot pass the gate. Delete the file before the
command, make the command always write it, or use stream mode instead. In
lint-staged, prefer stdout/stderr or separate report paths per task.

## `run` says the working directory was not found

`--run-cwd` is resolved from `--cwd`. Check the path, or omit `--run-cwd` to run in
the working directory.

## `run` reports no valid output

- Presets read their natural stream: `stdout` for ESLint and oxlint, `stderr` for
  Stylelint. Use `--verbose` to see the command and exit code.
- For a custom command, use `--report-stream` or `--report-file`. `auto` tries
  stdout, then stderr.
- A non-zero findings exit is fine when the report is valid. A spawn failure, missing
  report or invalid report exits `2`; the message includes the command exit code and
  a short output excerpt.
- If the binary is missing, install the linter or add it to `PATH`. There is no
  `npx -y` fallback.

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
