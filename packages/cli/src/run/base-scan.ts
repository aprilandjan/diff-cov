import { execFile } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import type { ChangedFile, Finding } from '@diff-cov/core'
import { parseReport } from '../lint/adapters.js'
import { toRepoPath } from '../lint/filter.js'
import { commandLine, executeCommand } from './execute.js'
import { presets, resolvePresetBinary, type PresetName } from './presets.js'

const execFileAsync = promisify(execFile)
const GIT_MAX_BUFFER = 64 * 1024 * 1024

const STRIP_BOOLEAN_FLAGS = new Set([
  '--fix',
  '--fix-suggestions',
  '--fix-dangerously',
  '--fix-dry-run',
  '--cache',
])

const STRIP_VALUE_FLAGS = new Set([
  '--fix-type',
  '--cache-location',
  '--cache-file',
  '--cache-strategy',
  '-o',
  '--output-file',
  '--format',
  '-f',
  '--formatter',
])

const PATH_VALUE_FLAGS = new Set(['-c', '--config', '--tsconfig', '--ignore-path'])

function toPosixPath(path: string): string {
  return path.split(sep).join('/')
}

function canonicalize(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

function resolveExternalPath(value: string, runCwd: string, root: string): string {
  if (isAbsolute(value)) return value
  const absolute = resolve(runCwd, value)
  const rel = relative(root, absolute)
  if (rel === '..' || rel.startsWith(`..${sep}`)) return absolute
  return value
}

export function sanitizeBaseLinterArgs(
  args: readonly string[],
  runCwd: string,
  root: string,
): string[] {
  const result: string[] = []
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!
    if (STRIP_BOOLEAN_FLAGS.has(arg)) continue

    const eqIndex = arg.indexOf('=')
    if (eqIndex > 0) {
      const flag = arg.slice(0, eqIndex)
      const value = arg.slice(eqIndex + 1)
      if (STRIP_BOOLEAN_FLAGS.has(flag) || STRIP_VALUE_FLAGS.has(flag)) continue
      if (PATH_VALUE_FLAGS.has(flag)) {
        result.push(`${flag}=${resolveExternalPath(value, runCwd, root)}`)
        continue
      }
      result.push(arg)
      continue
    }

    if (STRIP_VALUE_FLAGS.has(arg)) {
      i += 1
      continue
    }

    if (PATH_VALUE_FLAGS.has(arg) && i + 1 < args.length) {
      const value = args[i + 1]!
      result.push(arg, resolveExternalPath(value, runCwd, root))
      i += 1
      continue
    }

    result.push(arg)
  }
  return result
}

async function readBaseFile(
  root: string,
  baseRef: string,
  relPath: string,
): Promise<Buffer | null> {
  try {
    const { stdout } = await execFileAsync('git', ['show', `${baseRef}:${relPath}`], {
      cwd: root,
      encoding: 'buffer',
      maxBuffer: GIT_MAX_BUFFER,
      windowsHide: true,
    })
    return stdout
  } catch {
    return null
  }
}

function addAncestorDirs(target: Set<string>, relPosixPath: string): void {
  const parts = relPosixPath.split('/').filter(Boolean)
  for (let i = 1; i < parts.length; i += 1) {
    target.add(parts.slice(0, i).join('/'))
  }
}

async function createBaseOverlay(
  root: string,
  runCwd: string,
  restoredFiles: Map<string, Buffer>,
): Promise<{ overlayRoot: string; overlayRunCwd: string }> {
  const canonicalRoot = canonicalize(root)
  const canonicalRunCwd = canonicalize(runCwd)
  const rawRunCwdRel = relative(canonicalRoot, canonicalRunCwd)
  const runCwdRel =
    rawRunCwdRel && rawRunCwdRel !== '..' && !rawRunCwdRel.startsWith(`..${sep}`)
      ? toPosixPath(rawRunCwdRel)
      : ''

  const overlayRoot = canonicalize(await mkdtemp(join(tmpdir(), 'diff-cov-base-')))
  const expandedDirs = new Set<string>([''])

  if (runCwdRel) {
    expandedDirs.add(runCwdRel)
    addAncestorDirs(expandedDirs, runCwdRel)
  }
  for (const relPath of restoredFiles.keys()) {
    addAncestorDirs(expandedDirs, relPath)
  }

  const orderedDirs = [...expandedDirs].sort(
    (a, b) => (a ? a.split('/').length : 0) - (b ? b.split('/').length : 0),
  )

  for (const dirRel of orderedDirs) {
    const overlayDir = dirRel ? join(overlayRoot, dirRel) : overlayRoot
    await mkdir(overlayDir, { recursive: true })

    const sourceDir = dirRel ? join(canonicalRoot, dirRel) : canonicalRoot
    const entries = await readdir(sourceDir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (!dirRel && entry.name === '.git') continue
      const entryRel = dirRel ? `${dirRel}/${entry.name}` : entry.name
      if (expandedDirs.has(entryRel) || restoredFiles.has(entryRel)) continue

      const sourcePath = join(sourceDir, entry.name)
      const linkPath = join(overlayDir, entry.name)
      const linkType = entry.isDirectory() ? 'junction' : 'file'
      await symlink(sourcePath, linkPath, linkType).catch(() => {})
    }
  }

  for (const [relPath, content] of restoredFiles) {
    const destination = join(overlayRoot, relPath)
    await mkdir(dirname(destination), { recursive: true })
    await writeFile(destination, content)
  }

  const overlayRunCwd = runCwdRel ? join(overlayRoot, runCwdRel) : overlayRoot
  return { overlayRoot, overlayRunCwd }
}

export interface PresetBaseScanOptions {
  preset: PresetName
  root: string
  runCwd: string
  linterArgs: string[]
  verbose?: boolean
}

export async function scanPresetBase(
  files: ChangedFile[],
  baseRef: string,
  options: PresetBaseScanOptions,
): Promise<Finding[]> {
  const restoredFiles = new Map<string, Buffer>()
  for (const file of files) {
    const basePath = file.oldPath ?? file.path
    if (restoredFiles.has(basePath)) continue
    const content = await readBaseFile(options.root, baseRef, basePath)
    if (content !== null) restoredFiles.set(basePath, content)
  }

  if (restoredFiles.size === 0) return []

  const preset = presets[options.preset]
  const program = resolvePresetBinary(preset.tool, options.runCwd, options.root)
  const sanitizedArgs = sanitizeBaseLinterArgs(
    options.linterArgs,
    options.runCwd,
    canonicalize(options.root),
  )

  const { overlayRoot, overlayRunCwd } = await createBaseOverlay(
    options.root,
    options.runCwd,
    restoredFiles,
  )

  try {
    const targetFiles = [...restoredFiles.keys()].map((relPath) =>
      toPosixPath(relative(overlayRunCwd, join(overlayRoot, relPath))),
    )
    const args = preset.buildArgs(targetFiles, sanitizedArgs)
    const execution = { program, args, cwd: overlayRunCwd }

    if (options.verbose) {
      process.stderr.write(
        `diff-cov: base-command=${commandLine(execution)} cwd=${execution.cwd}\n`,
      )
    }

    const result = await executeCommand(execution)
    if (result.error) {
      process.stderr.write(
        `diff-cov: warning: worsen-only base scan failed to spawn ${preset.tool}: ${result.error.message}\n`,
      )
      return []
    }
    if (result.exitCode !== null && preset.fatalExitCodes?.includes(result.exitCode)) {
      process.stderr.write(
        `diff-cov: warning: worsen-only base scan exited with ${result.exitCode}; keeping head aggregate findings.\n`,
      )
      return []
    }

    const content = preset.stream === 'stdout' ? result.stdout : result.stderr
    if (content.trim().length === 0) return []

    let parsed
    try {
      parsed = parseReport(content, { cwd: overlayRunCwd, format: preset.format })
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      process.stderr.write(
        `diff-cov: warning: worsen-only base scan produced an unreadable report (${detail}); keeping head aggregate findings.\n`,
      )
      return []
    }

    return parsed.findings.map((finding) => ({
      ...finding,
      file: toRepoPath(overlayRoot, finding.file, overlayRunCwd),
    }))
  } finally {
    await rm(overlayRoot, { recursive: true, force: true }).catch(() => {})
  }
}
