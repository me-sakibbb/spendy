// Copies shared agent skills from .agents/skills (source, read by Antigravity) to
// .claude/skills (read by Claude Code). Copies, not symlinks, because symlinks are unreliable
// in git on Windows. `--check` exits 1 when the copies are out of date (used by CI).
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'

const root = join(import.meta.dirname, '..')
const source = join(root, '.agents', 'skills')
const target = join(root, '.claude', 'skills')
const check = process.argv.includes('--check')

function listFiles(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { recursive: true })
    .map((name) => join(dir, name))
    .filter((path) => statSync(path).isFile())
    .map((path) => relative(dir, path).replaceAll('\\', '/'))
    .sort()
}

function differences(a, b) {
  const filesA = listFiles(a)
  const filesB = listFiles(b)
  const all = [...new Set([...filesA, ...filesB])].sort()
  return all.filter((file) => {
    const pathA = join(a, file)
    const pathB = join(b, file)
    if (!existsSync(pathA) || !existsSync(pathB)) return true
    return !readFileSync(pathA).equals(readFileSync(pathB))
  })
}

if (check) {
  const changed = differences(source, target)
  if (changed.length > 0) {
    console.error('.claude/skills is out of date with .agents/skills. Run `pnpm agents:sync`.')
    for (const file of changed) console.error(`  ${file}`)
    process.exit(1)
  }
  console.log('.claude/skills matches .agents/skills.')
} else {
  // Build the new copy first so a failure never leaves .claude/skills half-written.
  const staging = mkdtempSync(join(tmpdir(), 'spendy-skills-'))
  cpSync(source, staging, { recursive: true })
  rmSync(target, { recursive: true, force: true })
  cpSync(staging, target, { recursive: true })
  rmSync(staging, { recursive: true, force: true })
  console.log(`Synced ${listFiles(target).length} file(s) to .claude/skills.`)
}
