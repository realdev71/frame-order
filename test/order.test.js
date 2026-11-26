import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import pngjs from 'pngjs'

const root = fileURLToPath(new URL('../', import.meta.url))
function solve(folder) {
  const text = execFileSync(process.execPath, [join(root, 'order.js'), folder], { encoding: 'utf8' })
  return text ? text.trimEnd().split('\n') : []
}
function temp(t) {
  const path = mkdtempSync(join(tmpdir(), 'frame-order-test-'))
  t.after(() => rmSync(path, { recursive: true, force: true }))
  return path
}
function png(width, height, pixel) {
  const image = new pngjs.PNG({ width, height })
  for (let i = 0; i < width * height; i++) image.data.set(pixel(i), i * 4)
  return pngjs.PNG.sync.write(image)
}
function fileName(seed, i) {
  return (
    createHash('sha256')
      .update(seed + '/' + i)
      .digest('hex')
      .slice(0, 16) + '.png'
  )
}

test('official Grist example reads 1 through 5', () => {
  assert.deepEqual(solve(join(root, 'examples', 'digits')), [
    '27cecfd2.png',
    '4e8585ae.png',
    '79e53b10.png',
    'c93f39e4.png',
    '914dc7bc.png',
  ])
})
test('empty directory, unrelated files and one mixed-case PNG', (t) => {
  const dir = temp(t)
  writeFileSync(join(dir, 'ignore.txt'), '')
  assert.deepEqual(solve(dir), [])
  writeFileSync(
    join(dir, 'one file.PNG'),
    png(1, 1, () => [8, 9, 7, 255])
  )
  assert.deepEqual(solve(dir), ['one file.PNG'])
})
test('keeps every visually identical frame, including invisible RGB values', (t) => {
  const dir = temp(t)
  for (const [i, name] of ['b.png', 'a.png', 'c.png'].entries()) {
    writeFileSync(
      join(dir, name),
      png(3, 9, () => [7, i * 30, 77, 0])
    )
  }
  assert.deepEqual(solve(dir), ['a.png', 'b.png', 'c.png'])
})
for (const seed of [71, 88]) {
  test('recovers a growing progress bar under filename shuffle ' + seed, (t) => {
    const dir = temp(t),
      names = []
    for (let i = 0; i < 18; i++) {
      const name = fileName(seed, i)
      names.push(name)
      writeFileSync(
        join(dir, name),
        png(72, 48, (p) => {
          const x = p % 72,
            y = Math.floor(p / 72)
          const v = y >= 18 && y < 26 && x >= 1 && x < 2 + 3 * i ? 18 : 245
          return [v, v, v, 255]
        })
      )
    }
    assert.deepEqual(solve(dir), names)
  })
}
test('orders 600 frames with the sparse search path', (t) => {
  const dir = temp(t),
    names = []
  for (let i = 0; i < 600; i++) {
    const name = fileName(99, i)
    names.push(name)
    writeFileSync(
      join(dir, name),
      png(40, 16, (p) => {
        const v = p <= i ? 20 : 240
        return [v, v, v, 255]
      })
    )
  }
  assert.deepEqual(solve(dir), names)
})
