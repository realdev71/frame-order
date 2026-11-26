import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pngjs from 'pngjs'

export type Image = { width: number; height: number; data: Buffer }
export type Frame = {
  digest: string
  names: string[]
  source: string
  color: Uint8Array
  detail: Uint8Array
  blocks: Uint32Array
}

export function decode(path: string): Image {
  const image: Image = pngjs.PNG.sync.read(readFileSync(path))
  // White is the display background for transparent pixels.
  for (let i = 0; i < image.data.length; i += 4) {
    const alpha = image.data[i + 3]
    if (alpha === 255) continue
    for (let j = i; j < i + 3; j++) {
      image.data[j] = Math.round(255 + ((image.data[j] - 255) * alpha) / 255)
    }
    image.data[i + 3] = 255
  }
  return image
}

export function digest(image: Image): string {
  return createHash('sha256').update(image.data).digest('hex')
}

function grayAt(image: Image, x: number, y: number): number {
  const i = 4 * (y * image.width + x)
  return Math.round((299 * image.data[i] + 587 * image.data[i + 1] + 114 * image.data[i + 2]) / 1000)
}

function thumbnail(image: Image, width: number, height: number, rgb: boolean): Uint8Array {
  const channels = rgb ? 3 : 1
  const out = new Uint8Array(width * height * channels)
  for (let y = 0; y < height; y++) {
    const top = Math.min(image.height - 1, Math.round((y * image.height) / height))
    const bottom = Math.max(top + 1, Math.round(((y + 1) * image.height) / height))
    for (let x = 0; x < width; x++) {
      const left = Math.min(image.width - 1, Math.round((x * image.width) / width))
      const right = Math.max(left + 1, Math.round(((x + 1) * image.width) / width))
      const count = (bottom - top) * (right - left)
      const index = (y * width + x) * channels
      let r = 0,
        g = 0,
        b = 0
      for (let sy = top; sy < bottom; sy++) {
        for (let sx = left; sx < right; sx++) {
          const p = 4 * (sy * image.width + sx)
          r += image.data[p]
          g += image.data[p + 1]
          b += image.data[p + 2]
        }
      }
      if (rgb) {
        out[index] = Math.round(r / count)
        out[index + 1] = Math.round(g / count)
        out[index + 2] = Math.round(b / count)
      } else {
        out[index] = Math.round((r * 0.299 + g * 0.587 + b * 0.114) / count)
      }
    }
  }
  return out
}

function blockSamples(image: Image): Uint32Array {
  const rows = Math.max(1, Math.floor(image.height / 8))
  const cols = Math.max(1, Math.floor(image.width / 8))
  const height = Math.min(24, rows),
    width = Math.min(32, cols)
  const out = new Uint32Array(width * height)
  const offsets = [
    [2, 1],
    [6, 3],
    [1, 5],
    [4, 6],
  ]
  for (let y = 0; y < height; y++) {
    const top = 8 * Math.floor((y * (rows - 1)) / Math.max(1, height - 1))
    for (let x = 0; x < width; x++) {
      const left = 8 * Math.floor((x * (cols - 1)) / Math.max(1, width - 1))
      let packed = 0
      for (const [dx, dy] of offsets) {
        packed =
          (packed << 8) |
          grayAt(image, Math.min(image.width - 1, left + dx), Math.min(image.height - 1, top + dy))
      }
      out[y * width + x] = packed
    }
  }
  return out
}

export function describe(image: Image, hash: string, source: string, name: string): Frame {
  return {
    digest: hash,
    names: [name],
    source,
    color: thumbnail(image, 24, 18, true),
    detail: thumbnail(image, 64, 48, false),
    blocks: blockSamples(image),
  }
}

// Measure jumps across compression block boundaries against other offsets.
export function blockiness(path: string): number {
  const image = decode(path)
  if (Math.min(image.width, image.height) < 48) return 0
  const x0 = Math.max(0, 8 * Math.floor((image.width - 512) / 16))
  const y0 = Math.max(0, 8 * Math.floor((image.height - 512) / 16))
  const width = Math.min(512, image.width),
    height = Math.min(512, image.height)
  const pixels = new Uint8Array(width * height)
  const sums = new Float64Array(16),
    counts = new Uint32Array(16)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const value = (pixels[i] = grayAt(image, x0 + x, y0 + y))
      if (x > 0) {
        const offset = (x - 1) % 8
        sums[offset] += Math.abs(value - pixels[i - 1])
        counts[offset]++
      }
      if (y > 0) {
        const offset = 8 + ((y - 1) % 8)
        sums[offset] += Math.abs(value - pixels[i - width])
        counts[offset]++
      }
    }
  }
  const means = sums.map((sum, i) => sum / counts[i])
  const ratio = (i: number) =>
    (means[i + 7] + 1) / (means.slice(i, i + 7).reduce((a, b) => a + b, 0) / 7 + 1)
  return (ratio(0) + ratio(8)) / 2
}
