import crossSpawn from 'cross-spawn'

export interface CommandExecution {
  program: string
  args: string[]
  cwd: string
  env?: NodeJS.ProcessEnv
}

export interface ExecutionResult {
  exitCode: number | null
  signal: NodeJS.Signals | null
  stdout: string
  stderr: string
  error?: NodeJS.ErrnoException
}

const MAX_OUTPUT = 64 * 1024 * 1024

export function executeCommand(command: CommandExecution): Promise<ExecutionResult> {
  return new Promise((resolvePromise) => {
    let stdout = ''
    let stderr = ''
    let spawnError: NodeJS.ErrnoException | undefined
    let settled = false

    const child = crossSpawn.spawn(command.program, command.args, {
      cwd: command.cwd,
      env: command.env ?? process.env,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    const finish = (exitCode: number | null, signal: NodeJS.Signals | null) => {
      if (settled) return
      settled = true
      resolvePromise({
        exitCode,
        signal,
        stdout,
        stderr,
        ...(spawnError ? { error: spawnError } : {}),
      })
    }

    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      if (stdout.length >= MAX_OUTPUT) return
      stdout += chunk
    })
    child.stderr?.on('data', (chunk: string) => {
      if (stderr.length >= MAX_OUTPUT) return
      stderr += chunk
    })
    child.on('error', (error) => {
      spawnError = error as NodeJS.ErrnoException
      finish(null, null)
    })
    child.on('close', (code, signal) => finish(code, signal))
  })
}

export function commandLine(command: CommandExecution): string {
  return [command.program, ...command.args].join(' ')
}
