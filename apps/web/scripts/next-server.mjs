import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const nextBin = require.resolve('next/dist/bin/next')

// Next.js App Router RSC requests add headers (Next-Router-State-Tree, etc.) on top of
// localhost cookies. Node's 16 KB default trips 431 and forces Next into a full-page reload.
const headerFlag = '--max-http-header-size=65536'
const currentOptions = process.env.NODE_OPTIONS ?? ''
const nodeOptions = currentOptions.includes('--max-http-header-size')
  ? currentOptions
  : [currentOptions, headerFlag].filter(Boolean).join(' ')

const child = spawn(process.execPath, [headerFlag, nextBin, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, NODE_OPTIONS: nodeOptions },
})

child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal)
  process.exit(code ?? 0)
})
