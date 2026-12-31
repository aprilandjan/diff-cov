---
'@diff-cov/core': minor
'@diff-cov/cli': minor
---

Add worsen-only filtering for aggregate lint rules in `diff-cov run` presets.

- Compare `max-lines`, `max-classes-per-file`, `complexity`,
  `sonarjs/cognitive-complexity`, `max-lines-per-function`, `max-statements`,
  `max-depth` and `max-params` metrics against the base version instead of using
  line intersection. New or worsened findings are reported with a delta; unchanged
  or improved findings are suppressed.
- Lazily scan the base contents in a temporary overlay, preserving relative linter
  configs and paths and stripping mutating or output flags.
- Add `--worsen-only` / `--no-worsen-only` and the `worsenOnly` config option
  (`true`, `false`, or an array of rule IDs). Presets default to enabled.
- Record diff hunks in `parseDiff`, add `mapHeadSpanToBase`, and expose the
  aggregate rule registry and finding filter from `@diff-cov/core`.
