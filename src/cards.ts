import { spawnSync } from 'node:child_process'
import { decode } from './image.ts'
import type { Frame } from './image.ts'

function prepareCard(path: string): Buffer | undefined {
  const { width, height, data } = decode(path)
  const stride = Math.max(1, Math.ceil(Math.max(width, height) / 400))
  const w = Math.ceil(width / stride),
    h = Math.ceil(height / stride)
  const border: number[][] = [[], [], []]
  const index = (x: number, y: number) => 4 * (y * stride * width + x * stride)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x > 0 && y > 0 && x < w - 1 && y < h - 1) continue
      for (let c = 0; c < 3; c++) border[c].push(data[index(x, y) + c])
    }
  }
  const bg = border.map((values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)])
  const contrast = new Uint8Array(w * h)
  let quiet = 0,
    peak = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = index(x, y)
      const v = Math.max(
        Math.abs(data[i] - bg[0]),
        Math.abs(data[i + 1] - bg[1]),
        Math.abs(data[i + 2] - bg[2])
      )
      contrast[y * w + x] = v
      if (v < 12) quiet++
      if (v > peak) peak = v
    }
  }
  if (peak < 30 || quiet / contrast.length < 0.62) return
  let left = w,
    top = h,
    right = -1,
    bottom = -1,
    ink = 0
  for (let i = 0; i < contrast.length; i++) {
    if (contrast[i] < 0.4 * peak) continue
    const x = i % w,
      y = Math.floor(i / w)
    left = Math.min(x, left)
    right = Math.max(x, right)
    top = Math.min(y, top)
    bottom = Math.max(y, bottom)
    ink++
  }
  if (ink < 5) return
  const gw = right - left + 1,
    gh = bottom - top + 1
  const tw = Math.max(1, Math.round((64 * gw) / gh))
  if (tw > 250) return
  const out = Buffer.alloc((tw + 32) * 96, 255)
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < tw; x++) {
      const src =
        (top + Math.floor(((y + 0.5) * gh) / 64)) * w + left + Math.floor(((x + 0.5) * gw) / tw)
      out[(16 + y) * (tw + 32) + 16 + x] = Math.round(255 * (1 - contrast[src] / peak))
    }
  }
  return Buffer.concat([Buffer.from('P5\n' + (tw + 32) + ' 96\n255\n'), out])
}

export function numericOrder(frames: Frame[]): number[] | undefined {
  if (frames.length < 3 || frames.length > 40) return
  const cards = frames.map((f) => prepareCard(f.source))
  if (cards.some((card) => card === undefined)) return
  const readings: { index: number; value: number }[] = []
  for (const [index, card] of cards.entries()) {
    let value: number | undefined
    for (const mode of ['7', '13']) {
      const result = spawnSync(
        'tesseract',
        ['stdin', 'stdout', '-l', 'eng', '--psm', mode, '-c', 'tessedit_char_whitelist=0123456789'],
        { input: card, encoding: 'utf8', timeout: 3000 }
      )
      if (result.error || result.status !== 0) return
      const text = result.stdout.trim()
      if (/^[0-9]{1,8}$/.test(text)) {
        value = Number(text)
        break
      }
    }
    if (value === undefined) return
    readings.push({ index, value })
  }
  readings.sort((a, b) => a.value - b.value)
  if (readings.some((r, i) => i > 0 && r.value !== readings[i - 1].value + 1)) return
  return readings.map((r) => r.index)
}
