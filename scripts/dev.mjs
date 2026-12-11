import { spawn, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
const apiManifest = readFileSync(new URL('../services/api/Cargo.toml', import.meta.url), 'utf8')
const minimumRustVersion = apiManifest.match(/^rust-version\s*=\s*"([\d.]+)"/m)?.[1]

if (!minimumRustVersion) {
  console.error('[dev] services/api/Cargo.toml 未声明 rust-version，无法检查 API 编译环境。')
  process.exit(1)
}

function failToolchainCheck(message) {
  console.error(`[dev] ${message}`)
  console.error(`[dev] API 需要 Rust ${minimumRustVersion} 或更新版本。请先安装 Rust/Cargo，或使用 rustup 在项目根目录执行：`)
  console.error('  rustup update stable')
  console.error('  rustup override set stable')
  console.error('[dev] 完成后重新执行 pnpm dev。仅查看前端可使用 pnpm dev:frontend。')
  process.exit(1)
}

// Check before launching Vite so an incompatible compiler does not leave the
// browser repeatedly proxying API requests to a service that never started.
for (const command of ['cargo', process.env.RUSTC || 'rustc']) {
  const result = spawnSync(command, ['--version'], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  })
  if (result.error || result.status !== 0) {
    failToolchainCheck(`无法运行 ${command}：${result.error?.message || result.stderr?.trim() || '工具链不可用'}`)
  }
  if (command === 'cargo') continue

  const currentVersion = result.stdout.match(/^rustc\s+(\d+\.\d+\.\d+)/)?.[1]
  if (!currentVersion) failToolchainCheck('无法识别当前 Rust 版本。')
  const current = currentVersion.split('.').map(Number)
  const minimum = minimumRustVersion.split('.').map(Number)
  const comparison = current.map((part, index) => part - (minimum[index] ?? 0)).find((difference) => difference !== 0) ?? 0
  if (comparison < 0) {
    failToolchainCheck(`当前 Rust ${currentVersion} 版本过低，API 无法编译；未启动开发服务。`)
  }
}

function getSpawnSpec(command, args) {
  if (process.platform !== 'win32' || !command.endsWith('.cmd')) {
    return { command, args }
  }

  // Windows cannot spawn .cmd files directly through Node's CreateProcess.
  // Route pnpm.cmd through cmd.exe to avoid spawn EINVAL.
  return {
    command: process.env.ComSpec ?? 'cmd.exe',
    args: ['/d', '/s', '/c', command, ...args],
  }
}

const processes = []
let shuttingDown = false

function launchProcess({ name, command, args }) {
  const spawnSpec = getSpawnSpec(command, args)
  const processRecord = {
    name,
    failed: false,
    child: spawn(spawnSpec.command, spawnSpec.args, {
      cwd: root,
      env: process.env,
      stdio: 'inherit',
      detached: process.platform !== 'win32',
      windowsHide: true,
    }),
  }
  processes.push(processRecord)

  const { child } = processRecord
  child.once('error', (error) => {
    processRecord.failed = true
    console.error(`[${name}] ${error.message}`)
    process.exitCode = 1
  })
  child.once('exit', (code, signal) => {
    if (shuttingDown) return
    if (code !== 0 || signal) {
      processRecord.failed = true
      console.error(`[${name}] exited with code ${code ?? 'signal ' + signal}`)
      console.error(`[dev] ${name} 服务已退出；修复后请重新执行 pnpm dev。`)
      process.exitCode = code ?? 1
    } else {
      console.log(`[dev] ${name} 服务已正常退出。`)
    }
  })
  return processRecord
}

function isRunning({ child, failed }) {
  return !failed && child.exitCode === null && child.signalCode === null
}

async function waitForApiReady(apiProcess) {
  while (!shuttingDown && isRunning(apiProcess)) {
    try {
      const response = await fetch('http://127.0.0.1:26626/health/live', {
        signal: AbortSignal.timeout(1000),
      })
      if (response.ok) {
        const health = await response.json()
        if (health.status === 'ok' && health.service === 'bookmark-vault-api') {
          return isRunning(apiProcess)
        }
      }
    } catch {
      // Cargo may still be compiling or the API may still be initializing.
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  return false
}

function stopChild(child) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve()

  if (process.platform === 'win32') {
    return new Promise((resolve) => {
      const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      })
      killer.once('close', resolve)
      killer.once('error', resolve)
    })
  }

  try {
    process.kill(-child.pid, 'SIGTERM')
  } catch {
    child.kill('SIGTERM')
  }
  return Promise.resolve()
}

async function shutdown(exitCode) {
  if (shuttingDown) return
  shuttingDown = true
  await Promise.all(processes.map(({ child }) => stopChild(child)))
  process.exit(exitCode)
}

process.once('SIGINT', () => void shutdown(130))
process.once('SIGTERM', () => void shutdown(143))

console.log('正在启动 API；首次启动可能需要等待 Rust 编译完成。API 就绪后将自动启动管理后台。')
console.log('侧边栏需要时单独执行 pnpm dev:sidebar。')

const apiProcess = launchProcess({
  name: 'api',
  command: 'cargo',
  args: ['run', '--locked', '--manifest-path', 'services/api/Cargo.toml'],
})

void waitForApiReady(apiProcess).then((ready) => {
  if (shuttingDown) return
  if (!ready) {
    console.error('[dev] API 未就绪，管理后台未启动。请查看上方 Cargo/API 错误。')
    process.exitCode = 1
    return
  }

  console.log('[dev] API 已就绪，正在启动管理后台。')
  launchProcess({
    name: 'admin',
    command: pnpm,
    args: ['--filter', '@bookmark-vault/admin-web', 'dev'],
  })
})
