import { spawnSync } from 'node:child_process'

const diff = spawnSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'], {
  encoding: 'utf8',
})
if (diff.status !== 0) {
  process.exit(diff.status ?? 1)
}

const files = diff.stdout.split('\0').filter(Boolean)
if (files.length === 0) {
  process.exit(0)
}

const prettier = spawnSync(
  process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
  ['exec', 'prettier', '--write', '--ignore-unknown', ...files],
  { stdio: 'inherit', shell: process.platform === 'win32' },
)
if (prettier.status !== 0) {
  process.exit(prettier.status ?? 1)
}

const add = spawnSync('git', ['add', '--', ...files], { stdio: 'inherit' })
process.exit(add.status ?? 0)
