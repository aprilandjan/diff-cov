import { mkdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runGit } from '@diff-cov/core'
import { main } from '../src/cli.js'
import { resolvePresetBinary } from '../src/run/presets.js'
import {
  captureStderr,
  captureStdout,
  commit,
  eslintJson,
  makeRepo,
  sarif,
  stylelintJson,
  write,
  writeFakeBin,
} from './helpers.js'

interface FakeOptions {
  argsFile?: string
  cwdFile?: string
  report?: string
  stream?: 'stdout' | 'stderr'
  exit?: number
  reportFile?: string
  noise?: string
}

function fakeScript(options: FakeOptions): string {
  const lines = ["const { writeFileSync } = require('node:fs')"]
  if (options.argsFile) {
    lines.push(
      `writeFileSync(${JSON.stringify(options.argsFile)}, JSON.stringify(process.argv.slice(2)))`,
    )
  }
  if (options.cwdFile) {
    lines.push(`writeFileSync(${JSON.stringify(options.cwdFile)}, process.cwd())`)
  }
  if (options.noise) lines.push(`process.stdout.write(${JSON.stringify(options.noise)})`)
  if (options.report) {
    const stream = options.stream ?? 'stdout'
    lines.push(`process.${stream}.write(${JSON.stringify(options.report)})`)
  }
  if (options.reportFile) {
    lines.push(
      `writeFileSync(${JSON.stringify(options.reportFile)}, ${JSON.stringify(options.report ?? '')})`,
    )
  }
  lines.push(`process.exit(${options.exit ?? 0})`)
  return lines.join('\n')
}

async function args(file: string): Promise<string[]> {
  return JSON.parse(await readFile(file, 'utf8')) as string[]
}

describe('run presets', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    process.exitCode = undefined
  })

  it('builds the eslint command with format json and parses stdout', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')
    const argsFile = join(root, '.args.json')
    await writeFakeBin(
      root,
      'eslint',
      fakeScript({ argsFile, report: eslintJson(join(root, 'src/a.ts'), [1]), exit: 1 }),
    )
    const stdout = captureStdout()

    await main([
      'node',
      'diff-cov',
      'run',
      'eslint',
      '--base',
      'all',
      '--cwd',
      root,
      '--linter-arg=--max-warnings=0',
    ])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/a.ts:1:1')
    expect(await args(argsFile)).toEqual(['--max-warnings=0', '.', '--format', 'json'])
  })

  it('appends lint-staged files, including paths with spaces', async () => {
    const root = await makeRepo()
    await write(root, 'src dir/a b.ts', 'line1\n')
    await commit(root, 'init')
    const argsFile = join(root, '.args.json')
    await writeFakeBin(
      root,
      'eslint',
      fakeScript({ argsFile, report: eslintJson(join(root, 'src dir/a b.ts'), [1]), exit: 1 }),
    )
    captureStdout()

    await main([
      'node',
      'diff-cov',
      'run',
      'eslint',
      'src dir/a b.ts',
      '--base',
      'all',
      '--cwd',
      root,
      '--linter-arg=--fix',
    ])

    expect(process.exitCode).toBe(1)
    expect(await args(argsFile)).toEqual(['--fix', 'src dir/a b.ts', '--format', 'json'])
  })

  it('runs from --cwd by default and finds the repo-root binary', async () => {
    const root = await makeRepo()
    const packageDir = join(root, 'packages/app')
    await write(root, 'packages/app/src/a.js', 'line1\n')
    await commit(root, 'init')
    await write(root, 'packages/app/src/a.js', 'line1\nline2\n')
    await runGit(root, ['add', 'packages/app/src/a.js'])
    const argsFile = join(root, '.args.json')
    const cwdFile = join(root, '.cwd.txt')
    await writeFakeBin(
      root,
      'eslint',
      fakeScript({
        argsFile,
        cwdFile,
        report: eslintJson(join(packageDir, 'src/a.js'), [2]),
        exit: 1,
      }),
    )
    const stdout = captureStdout()

    await main([
      'node',
      'diff-cov',
      'run',
      'eslint',
      'src/a.js',
      '--cwd',
      packageDir,
      '--scope',
      'staged',
      '--fail-on',
      'error',
    ])

    expect(process.exitCode).toBe(1)
    expect((await readFile(cwdFile, 'utf8')).endsWith(join('packages', 'app'))).toBe(true)
    expect(await args(argsFile)).toEqual(['src/a.js', '--format', 'json'])
    expect(stdout.output()).toContain('packages/app/src/a.js:2')
  })

  it('builds the stylelint command with its default glob and parses stderr', async () => {
    const root = await makeRepo()
    const argsFile = join(root, '.args.json')
    await writeFakeBin(
      root,
      'stylelint',
      fakeScript({
        argsFile,
        report: stylelintJson(join(root, 'src/a.css'), [1]),
        stream: 'stderr',
        exit: 2,
      }),
    )
    const stdout = captureStdout()

    await main(['node', 'diff-cov', 'run', 'stylelint', '--base', 'all', '--cwd', root])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/a.css:1:1')
    expect(await args(argsFile)).toEqual([
      '**/*.{css,pcss,postcss,scss,sass,less,sss}',
      '--formatter',
      'json',
      '--allow-empty-input',
    ])
  })

  it('builds the oxlint command with format sarif and parses stdout', async () => {
    const root = await makeRepo()
    const argsFile = join(root, '.args.json')
    await writeFakeBin(
      root,
      'oxlint',
      fakeScript({ argsFile, report: sarif('src/a.ts', [1]), exit: 1 }),
    )
    const stdout = captureStdout()

    await main(['node', 'diff-cov', 'run', 'oxlint', '--base', 'all', '--cwd', root])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/a.ts:1')
    expect(await args(argsFile)).toEqual(['.', '--format', 'sarif'])
  })

  it('does not propagate a findings exit code when no changed line has a finding', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')
    await write(root, 'src/a.ts', 'line1\nline2\n')
    await writeFakeBin(
      root,
      'eslint',
      fakeScript({ report: eslintJson(join(root, 'src/a.ts'), [1]), exit: 1 }),
    )
    const stdout = captureStdout()

    await main(['node', 'diff-cov', 'run', 'eslint', '--base', 'HEAD', '--cwd', root])

    expect(process.exitCode).toBe(0)
    expect(stdout.output()).not.toContain('src/a.ts:1')
  })

  it('exits 2 for an ESLint configuration error', async () => {
    const root = await makeRepo()
    await writeFakeBin(root, 'eslint', fakeScript({ stream: 'stderr', report: 'boom', exit: 2 }))
    const stderr = captureStderr()

    await main(['node', 'diff-cov', 'run', 'eslint', '--base', 'all', '--cwd', root])

    expect(process.exitCode).toBe(2)
    expect(stderr.output()).toContain('failed with exit 2')
  })

  it('exits 2 for a Stylelint usage or configuration error', async () => {
    const root = await makeRepo()
    await writeFakeBin(
      root,
      'stylelint',
      fakeScript({ stream: 'stderr', report: 'boom', exit: 78 }),
    )
    const stderr = captureStderr()

    await main(['node', 'diff-cov', 'run', 'stylelint', '--base', 'all', '--cwd', root])

    expect(process.exitCode).toBe(2)
    expect(stderr.output()).toContain('failed with exit 78')
  })

  it('exits 2 when oxlint exits without a valid SARIF report', async () => {
    const root = await makeRepo()
    await writeFakeBin(root, 'oxlint', fakeScript({ report: 'configuration error', exit: 1 }))
    const stderr = captureStderr()

    await main(['node', 'diff-cov', 'run', 'oxlint', '--base', 'all', '--cwd', root])

    expect(process.exitCode).toBe(2)
    expect(stderr.output()).toContain('not valid JSON')
    expect(stderr.output()).toContain('SARIF')
    expect(stderr.output()).toContain('configuration error')
  })

  it('exits 2 when the preset binary is missing and never falls back to npx', async () => {
    const root = await makeRepo()
    const emptyPath = await mkdir(join(tmpdir(), `diff-cov-empty-path-${Date.now()}`), {
      recursive: true,
    })
    const originalPath = process.env.PATH
    // Keep the system directories so git stays resolvable, but hide the linters.
    process.env.PATH = `${emptyPath}:/usr/bin:/bin`
    const stderr = captureStderr()

    try {
      await main(['node', 'diff-cov', 'run', 'eslint', '--base', 'all', '--cwd', root])
    } finally {
      process.env.PATH = originalPath
    }

    expect(process.exitCode).toBe(2)
    expect(stderr.output()).toContain('Cannot run eslint')
    expect(stderr.output()).toContain('Install eslint')
    expect(stderr.output()).not.toContain('npx')
    expect(resolvePresetBinary('eslint', root)).toBe('eslint')
  })

  it('reports a non-executable preset binary', async () => {
    const root = await makeRepo()
    await write(root, 'node_modules/.bin/eslint', '#!/bin/sh\nexit 0\n')
    const stderr = captureStderr()

    await main(['node', 'diff-cov', 'run', 'eslint', '--base', 'all', '--cwd', root])

    expect(process.exitCode).toBe(2)
    expect(stderr.output()).toContain('permission denied')
  })

  it('finds a repo-root preset binary when the child cwd is a package', async () => {
    const root = await makeRepo()
    const bin = await writeFakeBin(root, 'eslint', '')
    const packageDir = join(root, 'packages/app')
    await mkdir(packageDir, { recursive: true })

    expect(resolvePresetBinary('eslint', packageDir, root)).toBe(bin)
  })

  it('requires "--" for a custom command', async () => {
    const root = await makeRepo()
    const stderr = captureStderr()

    await main(['node', 'diff-cov', 'run', 'pnpm', 'run', 'lint:report', '--cwd', root])

    expect(process.exitCode).toBe(2)
    expect(stderr.output()).toContain('after "--"')
  })

  it('rejects a preset mixed with a custom command after "--"', async () => {
    const root = await makeRepo()
    const stderr = captureStderr()

    await main([
      'node',
      'diff-cov',
      'run',
      'eslint',
      '--base',
      'all',
      '--cwd',
      root,
      '--',
      process.execPath,
      '-e',
      'process.exit(0)',
    ])

    expect(process.exitCode).toBe(2)
    expect(stderr.output()).toContain('not both')
  })

  it('rejects report flags with a preset', async () => {
    const root = await makeRepo()
    const stderr = captureStderr()

    await main([
      'node',
      'diff-cov',
      'run',
      'eslint',
      '--report-file',
      'report.json',
      '--base',
      'all',
      '--cwd',
      root,
    ])

    expect(process.exitCode).toBe(2)
    expect(stderr.output()).toContain('only valid with a custom command')
  })
})

describe('run with a custom command', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    process.exitCode = undefined
  })

  it('runs a pnpm-style package script with flags after --', async () => {
    const root = await makeRepo()
    const argsFile = join(root, '.args.json')
    await writeFakeBin(
      root,
      'pnpm',
      fakeScript({ argsFile, report: eslintJson(join(root, 'src/a.ts'), [1]), exit: 0 }),
    )
    const originalPath = process.env.PATH
    process.env.PATH = `${join(root, 'node_modules', '.bin')}:${originalPath}`
    const stdout = captureStdout()

    try {
      await main([
        'node',
        'diff-cov',
        'run',
        '--base',
        'all',
        '--cwd',
        root,
        '--',
        'pnpm',
        '--silent',
        'run',
        'lint:report',
      ])
    } finally {
      process.env.PATH = originalPath
    }

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/a.ts:1:1')
    expect(await args(argsFile)).toEqual(['--silent', 'run', 'lint:report'])
  })

  it('auto-detects an ESLint report on stdout', async () => {
    const root = await makeRepo()
    const script = await write(
      root,
      '.report.cjs',
      `process.stdout.write(${JSON.stringify(eslintJson(join(root, 'src/a.ts'), [1]))})`,
    )
    const stdout = captureStdout()

    await main([
      'node',
      'diff-cov',
      'run',
      '--base',
      'all',
      '--cwd',
      root,
      '--',
      process.execPath,
      script,
    ])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/a.ts:1:1')
  })

  it('auto-detects a Stylelint report on stderr', async () => {
    const root = await makeRepo()
    const script = await write(
      root,
      '.report.cjs',
      `process.stderr.write(${JSON.stringify(stylelintJson(join(root, 'src/a.css'), [1]))}); process.exit(2)`,
    )
    const stdout = captureStdout()

    await main([
      'node',
      'diff-cov',
      'run',
      '--base',
      'all',
      '--cwd',
      root,
      '--',
      process.execPath,
      script,
    ])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/a.css:1:1')
  })

  it('prefers stdout when both streams contain reports', async () => {
    const root = await makeRepo()
    const script = await write(
      root,
      '.report.cjs',
      `process.stdout.write(${JSON.stringify(eslintJson(join(root, 'src/a.ts'), [1]))});` +
        `process.stderr.write(${JSON.stringify(stylelintJson(join(root, 'src/a.css'), [1]))})`,
    )
    const stdout = captureStdout()

    await main([
      'node',
      'diff-cov',
      'run',
      '--base',
      'all',
      '--cwd',
      root,
      '--',
      process.execPath,
      script,
    ])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/a.ts:1:1')
    expect(stdout.output()).not.toContain('src/a.css')
  })

  it('reads an explicit report file after the command', async () => {
    const root = await makeRepo()
    const reportFile = join(root, 'report.json')
    const script = await write(
      root,
      '.report.cjs',
      fakeScript({
        reportFile,
        report: eslintJson(join(root, 'src/a.ts'), [1]),
        noise: 'package output that is not a report',
        exit: 1,
      }),
    )
    const stdout = captureStdout()

    await main([
      'node',
      'diff-cov',
      'run',
      '--report-file',
      'report.json',
      '--report-stream',
      'stdout',
      '--base',
      'all',
      '--cwd',
      root,
      '--',
      process.execPath,
      script,
    ])

    expect(process.exitCode).toBe(1)
    expect(stdout.output()).toContain('src/a.ts:1:1')
  })

  it('honors an explicit stderr report stream', async () => {
    const root = await makeRepo()
    const script = await write(
      root,
      '.report.cjs',
      fakeScript({
        report: stylelintJson(join(root, 'src/a.css'), [1]),
        stream: 'stderr',
        noise: 'not json',
        exit: 2,
      }),
    )
    captureStdout()

    await main([
      'node',
      'diff-cov',
      'run',
      '--report-stream',
      'stderr',
      '--base',
      'all',
      '--cwd',
      root,
      '--',
      process.execPath,
      script,
    ])

    expect(process.exitCode).toBe(1)
  })

  it('ignores a non-zero command exit when the report is valid', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')
    await write(root, 'src/a.ts', 'line1\nline2\n')
    const script = await write(
      root,
      '.report.cjs',
      fakeScript({ report: eslintJson(join(root, 'src/a.ts'), [1]), exit: 78 }),
    )
    captureStdout()

    await main([
      'node',
      'diff-cov',
      'run',
      '--base',
      'HEAD',
      '--cwd',
      root,
      '--',
      process.execPath,
      script,
    ])

    expect(process.exitCode).toBe(0)
  })

  it('exits 2 when --report-file was not created', async () => {
    const root = await makeRepo()
    const script = await write(root, '.report.cjs', 'process.exit(0)')
    const stderr = captureStderr()

    await main([
      'node',
      'diff-cov',
      'run',
      '--report-file',
      'missing.json',
      '--base',
      'all',
      '--cwd',
      root,
      '--',
      process.execPath,
      script,
    ])

    expect(process.exitCode).toBe(2)
    expect(stderr.output()).toContain('was not created')
  })

  it('exits 2 when the command exits non-zero without a report', async () => {
    const root = await makeRepo()
    const script = await write(root, '.report.cjs', 'process.exit(1)')
    const stderr = captureStderr()

    await main([
      'node',
      'diff-cov',
      'run',
      '--base',
      'all',
      '--cwd',
      root,
      '--',
      process.execPath,
      script,
    ])

    expect(process.exitCode).toBe(2)
    expect(stderr.output()).toContain('No supported report')
  })

  it('exits 2 for an undetectable report', async () => {
    const root = await makeRepo()
    const script = await write(root, '.report.cjs', "process.stdout.write('{}')")
    const stderr = captureStderr()

    await main([
      'node',
      'diff-cov',
      'run',
      '--base',
      'all',
      '--cwd',
      root,
      '--',
      process.execPath,
      script,
    ])

    expect(process.exitCode).toBe(2)
    expect(stderr.output()).toContain('No supported report')
    expect(stderr.output()).toContain('SARIF')
  })

  it('includes the command output when no report is found', async () => {
    const root = await makeRepo()
    const script = await write(
      root,
      '.fail.cjs',
      "process.stderr.write('config broken'); process.exit(2)",
    )
    const stderr = captureStderr()

    await main([
      'node',
      'diff-cov',
      'run',
      '--base',
      'all',
      '--cwd',
      root,
      '--',
      process.execPath,
      script,
    ])

    expect(process.exitCode).toBe(2)
    expect(stderr.output()).toContain('config broken')
    expect(stderr.output()).toContain('exit 2')
  })

  it('rejects a stale report file after a failed command', async () => {
    const root = await makeRepo()
    await write(root, 'report.json', eslintJson(join(root, 'src/a.ts'), [1]))
    const script = await write(root, '.fail.cjs', 'process.exit(1)')
    const stderr = captureStderr()

    await main([
      'node',
      'diff-cov',
      'run',
      '--report-file',
      'report.json',
      '--base',
      'all',
      '--cwd',
      root,
      '--',
      process.execPath,
      script,
    ])

    expect(process.exitCode).toBe(2)
    expect(stderr.output()).toContain('not updated')
  })

  it('reports a missing --run-cwd', async () => {
    const root = await makeRepo()
    const stderr = captureStderr()

    await main([
      'node',
      'diff-cov',
      'run',
      '--run-cwd',
      'missing',
      '--base',
      'all',
      '--cwd',
      root,
      '--',
      process.execPath,
      '-e',
      'process.exit(0)',
    ])

    expect(process.exitCode).toBe(2)
    expect(stderr.output()).toContain('Working directory not found')
  })

  it('resolves --report-file from --cwd', async () => {
    const root = await makeRepo()
    const packageDir = join(root, 'packages/app')
    await write(root, 'packages/app/.keep', '')
    const script = await write(
      root,
      '.report.cjs',
      `require('node:fs').writeFileSync('report.json', ${JSON.stringify(
        eslintJson(join(packageDir, 'src/a.ts'), [1]),
      )})`,
    )
    captureStdout()

    await main([
      'node',
      'diff-cov',
      'run',
      '--report-file',
      'report.json',
      '--base',
      'all',
      '--cwd',
      packageDir,
      '--',
      process.execPath,
      script,
    ])

    expect(process.exitCode).toBe(1)
    expect(await readFile(join(packageDir, 'report.json'), 'utf8')).toContain('src/a.ts')
  })

  it('skips the command and report when there are no changed lines', async () => {
    const root = await makeRepo()
    await write(root, 'src/a.ts', 'line1\n')
    await commit(root, 'init')
    const stdout = captureStdout()
    const stderr = captureStderr()

    await main([
      'node',
      'diff-cov',
      'run',
      '--report-file',
      'missing.json',
      '--base',
      'HEAD',
      '--cwd',
      root,
      '--',
      process.execPath,
      '-e',
      'process.exit(9)',
    ])

    expect(process.exitCode).toBe(0)
    expect(stdout.output()).toContain('no changed lines')
    expect(stderr.output()).not.toContain('Report file')
  })

  it('passes lint-staged paths with spaces as argv', async () => {
    const root = await makeRepo()
    const argsFile = join(root, '.args.json')
    const script = await write(root, '.report.cjs', fakeScript({ argsFile, report: '[]', exit: 0 }))
    captureStdout()

    await main([
      'node',
      'diff-cov',
      'run',
      '--base',
      'all',
      '--cwd',
      root,
      '--',
      process.execPath,
      script,
      'src dir/a b.ts',
    ])

    expect(process.exitCode).toBe(0)
    expect(await args(argsFile)).toEqual(['src dir/a b.ts'])
  })

  it('runs the command in --run-cwd', async () => {
    const root = await makeRepo()
    await write(root, 'packages/app/.keep', '')
    const cwdFile = join(root, '.cwd.txt')
    const script = await write(root, '.report.cjs', fakeScript({ cwdFile, report: '[]', exit: 0 }))
    captureStdout()

    await main([
      'node',
      'diff-cov',
      'run',
      '--run-cwd',
      'packages/app',
      '--base',
      'all',
      '--cwd',
      root,
      '--',
      process.execPath,
      script,
    ])

    expect(process.exitCode).toBe(0)
    expect((await readFile(cwdFile, 'utf8')).endsWith(join('packages', 'app'))).toBe(true)
  })

  it('prints the command, report source and exit code with --verbose', async () => {
    const root = await makeRepo()
    const script = await write(root, '.report.cjs', fakeScript({ report: '[]', exit: 1 }))
    captureStdout()
    const stderr = captureStderr()

    await main([
      'node',
      'diff-cov',
      'run',
      '--verbose',
      '--base',
      'all',
      '--cwd',
      root,
      '--',
      process.execPath,
      script,
    ])

    expect(stderr.output()).toContain('command=')
    expect(stderr.output()).toContain('report=stdout')
    expect(stderr.output()).toContain('command-exit=1')
  })

  it('uses the same summary and filter as lint', async () => {
    const root = await makeRepo()
    const report = sarif('src/a.ts', [1, 2])
    const input = await write(root, 'report.sarif', report)
    const script = await write(
      root,
      '.report.cjs',
      `process.stdout.write(${JSON.stringify(report)})`,
    )

    const lintOut = captureStdout()
    await main([
      'node',
      'diff-cov',
      'lint',
      '--json',
      '--base',
      'all',
      '--cwd',
      root,
      '--report-file',
      input,
    ])
    const lintOutput = lintOut.output()
    vi.restoreAllMocks()

    const runOut = captureStdout()
    await main([
      'node',
      'diff-cov',
      'run',
      '--json',
      '--base',
      'all',
      '--cwd',
      root,
      '--',
      process.execPath,
      script,
    ])
    const runOutput = runOut.output()

    expect(JSON.parse(runOutput)).toEqual(JSON.parse(lintOutput))
  })
})
