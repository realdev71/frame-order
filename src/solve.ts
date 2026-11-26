import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { blockiness, decode, describe, digest } from './image.ts'
import type { Frame } from './image.ts'
import { numericOrder } from './cards.ts'
import { visualPath } from './path.ts'

function orient(path: number[], frames: Frame[]): number[] {
  const n = Math.min(path.length, 48)
  const samples = Array.from(
    { length: n },
    (_, i) => frames[path[Math.floor((i * (path.length - 1)) / (n - 1))]].detail
  )
  // On a slide or drawing, the same paper can remain visible in the corners
  // even after the foreground grows to cover most of the frame.
  const corners = [0, 63, 47 * 64, 48 * 64 - 1]
  const stable = corners
    .map((p) => samples.map((d) => d[p]))
    .filter((values) => Math.max(...values) - Math.min(...values) < 10)
    .map((values) => values.reduce((a, b) => a + b, 0) / n)
  const paper = stable.find((v) => stable.filter((w) => Math.abs(w - v) < 10).length >= 2)
  const stats = samples.map((detail) => {
    const histogram = new Uint32Array(32)
    let total = 0,
      dark = 0
    for (const pixel of detail) {
      histogram[pixel >> 3]++
      total += pixel
      if (pixel < 18) dark++
    }
    const shade = paper ?? histogram.indexOf(Math.max(...histogram)) * 8 + 3.5
    let ink = 0,
      quiet = 0
    for (const v of detail) {
      ink += Math.abs(v - shade)
      if (Math.abs(v - shade) < 10) quiet++
    }
    return {
      dark: dark / detail.length > 0.95,
      mean: total / detail.length,
      ink: ink / detail.length,
      quiet: quiet / detail.length,
    }
  })
  const first = stats[0],
    last = stats[n - 1]
  if (first.dark !== last.dark && Math.abs(first.mean - last.mean) > 18) {
    return first.dark ? path : path.reverse()
  }
  const ink = stats.map((s) => s.ink)
  if (
    stats.reduce((s, v) => s + v.quiet, 0) > (paper === undefined ? 0.55 : 0.4) * n &&
    Math.max(...ink) - Math.min(...ink) > 0.25
  ) {
    const avg = ink.reduce((a, b) => a + b, 0) / n
    let cross = 0,
      timeVar = 0,
      inkVar = 0
    for (let i = 0; i < n; i++) {
      const t = i - (n - 1) / 2,
        value = ink[i] - avg
      cross += t * value
      timeVar += t * t
      inkVar += value * value
    }
    const trend = cross / Math.sqrt(timeVar * inkVar)
    if (Math.abs(trend) > 0.85) return trend > 0 ? path : path.reverse()
  }
  if (path.length >= 8) {
    const spike = (ids: number[]) => {
      const [a, b, c] = ids.map((i) => blockiness(frames[i].source))
      return a - (b + c) / 2
    }
    const a = spike(path.slice(0, 3)),
      b = spike(path.slice(-3).reverse())
    if (Math.max(a, b) > 0.06 && Math.abs(a - b) > 0.06) return a > b ? path : path.reverse()
  }
  return path[0] < path[path.length - 1] ? path : path.reverse()
}

export function solve(directory: string): string[] {
  const names = readdirSync(directory, { withFileTypes: true })
    .filter((e) => e.isFile() && /\.png$/i.test(e.name))
    .map((e) => e.name)
    .sort()
  if (names.length < 2) return names
  const groups = new Map<string, Frame>()
  for (const name of names) {
    const source = join(directory, name),
      image = decode(source),
      hash = digest(image)
    const known = groups.get(hash)
    if (known) known.names.push(name)
    else groups.set(hash, describe(image, hash, source, name))
  }
  const frames = [...groups.values()].sort((a, b) => (a.digest < b.digest ? -1 : 1))
  if (frames.length === 1) return frames[0].names
  const path = numericOrder(frames) ?? orient(visualPath(frames), frames)
  return path.flatMap((i) => frames[i].names)
}
