// Automated release script for Spendy:
//   1. Verifies the working tree is clean (unless --dry-run)
//   2. Pushes unpushed commits to origin (triggering Vercel GitHub auto-deploy), or runs `vercel --prod` with --vercel-cli
//   3. Checks the latest Android `preview` build on EAS and decides whether a new APK build
//      (with auto version bump when needed) or an EAS Update OTA is required.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(import.meta.dirname, '..')
const MOBILE_DIR = join(ROOT, 'apps', 'mobile')
const APP_JSON_PATH = join(MOBILE_DIR, 'app.json')
const IS_WIN = process.platform === 'win32'

const NATIVE_PATHS = ['apps/mobile/app.json', 'apps/mobile/eas.json', 'apps/mobile/package.json']
const NATIVE_PREFIXES = ['apps/mobile/modules/', 'apps/mobile/assets/']

function parseArgs(argv) {
  const opts = {
    dryRun: false,
    forceApk: false,
    forceOta: false,
    bump: 'patch',
    vercelCli: false,
    skipWeb: false,
    skipMobile: false,
    message: null,
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--dry-run') opts.dryRun = true
    else if (arg === '--force-apk') opts.forceApk = true
    else if (arg === '--force-ota') opts.forceOta = true
    else if (arg === '--vercel-cli') opts.vercelCli = true
    else if (arg === '--skip-web') opts.skipWeb = true
    else if (arg === '--skip-mobile') opts.skipMobile = true
    else if (arg === '--bump') {
      const next = argv[++i]
      if (next !== 'patch' && next !== 'minor') {
        fail('--bump must be "patch" or "minor"')
      }
      opts.bump = next
    } else if (arg === '-m' || arg === '--message') {
      const next = argv[++i]
      if (!next) fail(`${arg} requires a message`)
      opts.message = next
    } else if (arg === '-h' || arg === '--help') {
      printHelp()
      process.exit(0)
    } else {
      fail(`Unknown flag: ${arg}`)
    }
  }
  if (opts.forceApk && opts.forceOta) {
    fail('Cannot use --force-apk and --force-ota together')
  }
  return opts
}

function printHelp() {
  console.log(`Usage: pnpm release [options]

Options:
  --dry-run         Print planned steps without pushing, bumping, or running EAS
  --force-apk       Force a new Android preview APK build
  --force-ota       Force an Android preview OTA update
  --bump <kind>     Version bump for new APK: patch (default) or minor
  --vercel-cli      Also run \`vercel --prod --yes\` after git push
  --skip-web        Skip git push / Vercel deployment
  --skip-mobile     Skip EAS APK / OTA release
  -m, --message     Custom OTA update message (defaults to latest commit subject)
`)
}

function fail(msg) {
  console.error(`\n[release] Error: ${msg}`)
  process.exit(1)
}

function runCapture(cmd, args, { cwd = ROOT, env = process.env, shell = false } = {}) {
  const res = spawnSync(cmd, args, { cwd, env, shell, encoding: 'utf8' })
  return {
    status: res.status ?? 1,
    stdout: (res.stdout ?? '').trim(),
    stderr: (res.stderr ?? '').trim(),
    error: res.error,
  }
}

function runInherit(cmd, args, { cwd = ROOT, env = process.env, shell = false } = {}) {
  const res = spawnSync(cmd, args, { cwd, env, shell, stdio: 'inherit' })
  if (res.status !== 0) {
    fail(`Command failed (${res.status}): ${cmd} ${args.join(' ')}`)
  }
}

function loadExpoTokenEnv() {
  if (process.env.EXPO_TOKEN) return process.env
  for (const candidate of [join(MOBILE_DIR, '.env.local'), join(ROOT, '.env.local')]) {
    if (!existsSync(candidate)) continue
    const content = readFileSync(candidate, 'utf8')
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim()
      if (!line || line.startsWith('#')) continue
      const match = /^EXPO_TOKEN\s*=\s*(.+)$/.exec(line)
      if (match) {
        const value = match[1].trim().replace(/^(['"])(.*)\1$/, '$2')
        if (value) {
          console.log(`[release] Loaded EXPO_TOKEN from ${candidate}`)
          return { ...process.env, EXPO_TOKEN: value }
        }
      }
    }
  }
  return process.env
}

function isNativePath(filePath) {
  const normalized = filePath.replaceAll('\\', '/')
  if (NATIVE_PATHS.includes(normalized)) return true
  return NATIVE_PREFIXES.some((prefix) => normalized.startsWith(prefix))
}

function bumpSemver(version, kind) {
  const parts = version.split('.').map((n) => Number.parseInt(n, 10))
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    fail(`Invalid semver version in app.json: "${version}"`)
  }
  if (kind === 'minor') return `${parts[0]}.${parts[1] + 1}.0`
  return `${parts[0]}.${parts[1]}.${parts[2] + 1}`
}

function getUpstreamRef() {
  const upstream = runCapture('git', ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'])
  if (upstream.status === 0 && upstream.stdout) return upstream.stdout
  const branch = runCapture('git', ['rev-parse', '--abbrev-ref', 'HEAD'])
  if (branch.status === 0 && branch.stdout && branch.stdout !== 'HEAD') {
    const remoteRef = `origin/${branch.stdout}`
    const exists = runCapture('git', ['rev-parse', '--verify', remoteRef])
    if (exists.status === 0) return remoteRef
  }
  return null
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  const easEnv = loadExpoTokenEnv()

  // Step A: Clean tree check
  const dirty = runCapture('git', ['status', '--porcelain'])
  if (dirty.status !== 0) fail(dirty.stderr || 'Failed to check git status')
  if (dirty.stdout.length > 0) {
    if (opts.dryRun) {
      console.log(
        '[release] [dry-run] Working tree has uncommitted changes (would abort without --dry-run).',
      )
    } else {
      fail('Working tree is not clean. Commit or stash your changes before running `pnpm release`.')
    }
  }

  // Step B: Push / Vercel
  if (!opts.skipWeb) {
    const upstream = getUpstreamRef()
    const aheadRes = upstream
      ? runCapture('git', ['rev-list', '--count', `${upstream}..HEAD`])
      : { status: 1, stdout: '0' }
    const ahead = Number.parseInt(aheadRes.stdout || '0', 10) || 0

    if (!upstream || ahead > 0) {
      if (opts.dryRun) {
        console.log(
          `[release] [dry-run] Would push ${ahead > 0 ? `${ahead} commit(s)` : 'branch'} to remote (triggers Vercel auto-deploy).`,
        )
      } else {
        console.log(
          `[release] Pushing to remote (${ahead} commit(s) ahead — triggers Vercel auto-deploy)...`,
        )
        runInherit('git', ['push'])
      }
    } else {
      console.log('[release] Already pushed to remote (Vercel up to date).')
    }

    if (opts.vercelCli) {
      if (opts.dryRun) {
        console.log('[release] [dry-run] Would run: vercel --prod --yes')
      } else {
        console.log('[release] Deploying via Vercel CLI...')
        runInherit('vercel', ['--prod', '--yes'], { shell: IS_WIN })
      }
    }
  }

  // Step C: Mobile APK vs OTA
  if (opts.skipMobile) {
    console.log('[release] Skipping mobile release (--skip-mobile).')
    return
  }

  const appJson = JSON.parse(readFileSync(APP_JSON_PATH, 'utf8'))
  const currentVersion = appJson?.expo?.version
  if (!currentVersion) fail('Could not read expo.version from apps/mobile/app.json')

  console.log('[release] Checking latest Android preview build on EAS...')
  const buildListRes = runCapture(
    'npx',
    [
      'eas-cli',
      'build:list',
      '--platform',
      'android',
      '--build-profile',
      'preview',
      '--limit',
      '1',
      '--json',
      '--non-interactive',
    ],
    { cwd: MOBILE_DIR, env: easEnv, shell: IS_WIN },
  )

  let lastBuildCommit = null
  let lastBuildVersion = null

  if (buildListRes.status === 0 && buildListRes.stdout) {
    try {
      const parsed = JSON.parse(buildListRes.stdout)
      const latest = Array.isArray(parsed) ? parsed[0] : parsed
      lastBuildCommit = latest?.gitCommitHash ?? null
      lastBuildVersion = latest?.appVersion ?? null
      if (latest) {
        console.log(
          `[release] Latest EAS preview build: v${lastBuildVersion ?? '?'} (${latest.status ?? 'unknown'}, commit ${lastBuildCommit?.slice(0, 7) ?? '?'})`,
        )
      }
    } catch {
      // Fall through to warning/error handling below
    }
  }

  if (buildListRes.status !== 0) {
    const errText = buildListRes.stderr || buildListRes.stdout || 'eas-cli build:list failed'
    if (!opts.dryRun) {
      console.error(errText)
      fail(
        'Could not query EAS builds. Set EXPO_TOKEN in apps/mobile/.env.local or run `npx eas-cli login` as sakibbb.',
      )
    }
    console.warn(
      '[release] [dry-run] Could not query EAS builds (auth/network). Falling back to last commit touching apps/mobile/app.json for diff preview.',
    )
    const fallback = runCapture('git', [
      'log',
      '-n',
      '1',
      '--format=%H',
      '--',
      'apps/mobile/app.json',
    ])
    if (fallback.status === 0 && fallback.stdout) {
      lastBuildCommit = fallback.stdout
    }
  }

  let changedNativeFiles = []
  if (lastBuildCommit) {
    const diffRes = runCapture('git', ['diff', '--name-only', `${lastBuildCommit}..HEAD`])
    if (diffRes.status === 0 && diffRes.stdout) {
      changedNativeFiles = diffRes.stdout.split(/\r?\n/).filter(isNativePath)
    }
  }

  let needsApk = false
  let reason = ''
  if (opts.forceApk) {
    needsApk = true
    reason = '--force-apk specified'
  } else if (opts.forceOta) {
    needsApk = false
    reason = '--force-ota specified'
  } else if (lastBuildVersion && currentVersion !== lastBuildVersion) {
    needsApk = true
    reason = `app.json version (${currentVersion}) differs from latest EAS build (${lastBuildVersion})`
  } else if (!lastBuildCommit) {
    needsApk = true
    reason = 'no previous EAS preview build found'
  } else if (changedNativeFiles.length > 0) {
    needsApk = true
    reason = `native-affecting changes since ${lastBuildCommit.slice(0, 7)}: ${changedNativeFiles.join(', ')}`
  } else {
    needsApk = false
    reason = `JS/asset-only changes since ${lastBuildCommit.slice(0, 7)}`
  }

  console.log(`[release] Decision: ${needsApk ? 'NEW APK BUILD' : 'OTA UPDATE'} (${reason})`)

  if (needsApk) {
    const shouldBump = !lastBuildVersion || currentVersion === lastBuildVersion
    if (shouldBump) {
      const nextVersion = bumpSemver(currentVersion, opts.bump)
      if (opts.dryRun) {
        console.log(
          `[release] [dry-run] Would bump app.json version ${currentVersion} -> ${nextVersion}, commit, and push.`,
        )
      } else {
        appJson.expo.version = nextVersion
        writeFileSync(APP_JSON_PATH, `${JSON.stringify(appJson, null, 2)}\n`, 'utf8')
        console.log(
          `[release] Bumped apps/mobile/app.json version: ${currentVersion} -> ${nextVersion}`,
        )
        runInherit('git', ['add', 'apps/mobile/app.json'])
        runInherit('git', ['commit', '-m', `chore(mobile): bump Android version to ${nextVersion}`])
        runInherit('git', ['push'])
      }
    } else {
      console.log(
        `[release] Keeping existing bumped version ${currentVersion} (already ahead of ${lastBuildVersion}).`,
      )
    }

    if (opts.dryRun) {
      console.log(
        '[release] [dry-run] Would run: npx eas-cli build --profile preview --platform android --non-interactive',
      )
    } else {
      console.log('[release] Starting EAS Android preview APK build...')
      runInherit(
        'npx',
        ['eas-cli', 'build', '--profile', 'preview', '--platform', 'android', '--non-interactive'],
        {
          cwd: MOBILE_DIR,
          env: easEnv,
          shell: IS_WIN,
        },
      )
    }
  } else {
    const commitSubject =
      runCapture('git', ['log', '-n', '1', '--format=%s']).stdout || 'OTA update'
    const otaMessage = opts.message ?? commitSubject
    if (opts.dryRun) {
      console.log(
        `[release] [dry-run] Would run: npx eas-cli update --platform android --channel preview --environment preview --message "${otaMessage}"`,
      )
    } else {
      console.log(`[release] Publishing EAS Update OTA (${otaMessage})...`)
      runInherit(
        'npx',
        [
          'eas-cli',
          'update',
          '--platform',
          'android',
          '--channel',
          'preview',
          '--environment',
          'preview',
          '--message',
          otaMessage,
        ],
        { cwd: MOBILE_DIR, env: easEnv, shell: IS_WIN },
      )
    }
  }
}

main()
