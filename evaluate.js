import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const directory = process.argv[2]
if (!directory) throw new Error('Usage: node evaluate.js DIRECTORY [SEED]')
const sources = readdirSync(directory, { withFileTypes: true })
  .filter((e) => e.isFile() && /\.png$/i.test(e.name))
  .map((e) => e.name)
  .sort()
if (sources.length < 2) throw new Error('Expected at least two PNGs with chronological filenames')
const tmp = mkdtempSync(join(tmpdir(), 'frame-order-eval-'))
try {
  const ranks = new Map()
  for (const [rank, source] of sources.entries()) {
    const name =
      createHash('sha256')
        .update((process.argv[3] ?? '17') + '/' + rank)
        .digest('hex') + '.png'
    copyFileSync(join(directory, source), join(tmp, name))
    ranks.set(name, rank)
  }
  const script = fileURLToPath(new URL('./order.js', import.meta.url))
  const output = execFileSync(process.execPath, [script, tmp], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
  const names = output.trimEnd().split('\n')
  if (
    names.length !== ranks.size ||
    new Set(names).size !== ranks.size ||
    names.some((n) => !ranks.has(n))
  ) {
    throw new Error('Each input filename must appear exactly once')
  }
  let forward = 0,
    reverse = 0
  for (let i = 1; i < names.length; i++) {
    const step = ranks.get(names[i]) - ranks.get(names[i - 1])
    if (step === 1) forward++
    if (step === -1) reverse++
  }
  const total = names.length - 1
  console.log(
    'Forward joins ' +
      forward +
      '/' +
      total +
      '. Neighbors in either direction ' +
      (forward + reverse) +
      '/' +
      total +
      '.'
  )
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
