import type { Frame } from './image.ts'

type Vector = Float32Array | Uint8Array
type Edge = { a: number; b: number; visual: number; changed: number; cost: number }

function median(values: number[]): number {
  values.sort((a, b) => a - b)
  const middle = Math.floor(values.length / 2)
  return (values[middle] + values[Math.floor((values.length - 1) / 2)]) / 2
}

function motionProfiles(frames: Frame[], sample: number[]): Float32Array[] {
  const w = 64,
    h = 48,
    background = new Float32Array(w * h)
  for (let p = 0; p < background.length; p++) {
    background[p] = median(sample.map((i) => frames[i].detail[p]))
  }
  const masses: number[] = []
  const profiles = frames.map((frame) => {
    const bins = new Float32Array(w + h)
    let mass = 0
    for (let p = 0; p < background.length; p++) {
      const v = Math.abs(frame.detail[p] - background[p])
      bins[p % w] += v
      bins[w + Math.floor(p / w)] += v
      mass += v
    }
    masses.push(mass)
    return bins
  })
  const prior = Math.max(1, 0.02 * median([...masses]))
  for (const [i, bins] of profiles.entries()) {
    for (const [start, size] of [
      [0, w],
      [w, h],
    ]) {
      let sum = 0
      for (let j = 0; j < size; j++) {
        sum += bins[start + j]
        bins[start + j] = (sum + (prior * (j + 1)) / size) / (masses[i] + prior)
      }
    }
  }
  return profiles
}

function features(frames: Frame[]): Float32Array[] {
  const n = Math.min(128, frames.length)
  const sample = Array.from({ length: n }, (_, i) => Math.floor((i * (frames.length - 1)) / (n - 1)))
  const groups: [Vector[], number][] = [
    [frames.map((f) => f.color), 0.55],
    [frames.map((f) => f.detail), 0.35],
    [motionProfiles(frames, sample), 0.1],
  ]
  const size = groups.reduce((sum, [v]) => sum + v[0].length, 0)
  const out = frames.map(() => new Float32Array(size))
  let offset = 0
  for (const [vectors, weight] of groups) {
    const mean = new Float64Array(vectors[0].length)
    for (const i of sample) for (let j = 0; j < mean.length; j++) mean[j] += vectors[i][j] / n
    let variance = 0
    for (const i of sample) {
      for (let j = 0; j < mean.length; j++) variance += (vectors[i][j] - mean[j]) ** 2
    }
    const scale = Math.sqrt(weight) / Math.max(1e-5, Math.sqrt(variance / n))
    for (const [i, vector] of vectors.entries()) {
      for (let j = 0; j < mean.length; j++) out[i][offset + j] = (vector[j] - mean[j]) * scale
    }
    offset += mean.length
  }
  return out
}

class Chains {
  links: number[][]
  parent: number[]
  remaining: number
  constructor(size: number) {
    this.links = Array.from({ length: size }, () => [])
    this.parent = Array.from({ length: size }, (_, i) => i)
    this.remaining = size
  }
  root(i: number): number {
    while (i !== this.parent[i]) {
      this.parent[i] = this.parent[this.parent[i]]
      i = this.parent[i]
    }
    return i
  }
  join(a: number, b: number) {
    if (this.links[a].length === 2 || this.links[b].length === 2) return
    const left = this.root(a),
      right = this.root(b)
    if (left === right) return
    this.parent[left] = right
    this.links[a].push(b)
    this.links[b].push(a)
    this.remaining--
  }
  walk(): number[] {
    const path: number[] = []
    let previous = -1,
      current = this.links.findIndex((v) => v.length === 1)
    while (current >= 0) {
      path.push(current)
      const next = this.links[current].find((i) => i !== previous) ?? -1
      previous = current
      current = next
    }
    return path
  }
}

// Sort endpoints along several deterministic projections. Neighbors on a
// projection are candidates only. Their full features determine the edge cost.
function projections(vectors: Float32Array[]): Float64Array[] {
  // Average color preserves a slow fade or a progressively filled drawing.
  const result = [
    Float64Array.from(vectors, (vector) => {
      let sum = 0
      for (let j = 0; j < 24 * 18 * 3; j++) sum += vector[j]
      return sum
    }),
  ]
  let state = 812
  for (let k = 0; k < 8; k++) {
    const signs = new Int8Array(vectors[0].length)
    for (let j = 0; j < signs.length; j++) {
      state ^= state << 13
      state ^= state >>> 17
      state ^= state << 5
      signs[j] = state < 0 ? -1 : 1
    }
    result.push(
      Float64Array.from(vectors, (v) => {
        let sum = 0
        for (let j = 0; j < signs.length; j++) sum += v[j] * signs[j]
        return sum
      })
    )
  }
  return result
}

function candidatePairs(ids: number[], n: number, projected: Float64Array[]): Iterable<number> {
  const pairs = new Set<number>()
  const add = (a: number, b: number) => pairs.add(Math.min(a, b) * n + Math.max(a, b))
  if (ids.length <= 512) {
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) add(ids[i], ids[j])
  } else {
    for (const values of projected) {
      const sorted = [...ids].sort((a, b) => values[a] - values[b] || a - b)
      for (let i = 0; i < sorted.length; i++) {
        for (let j = i + 1; j < Math.min(i + 9, sorted.length); j++) add(sorted[i], sorted[j])
      }
    }
  }
  return pairs
}

function refine(path: number[], matrix: Float64Array): number[] {
  const n = path.length
  const cost = (a: number, b: number) => (a < 0 || b < 0 ? 0 : matrix[a * n + b])
  for (let pass = 0; pass < 40; pass++) {
    let best = 1e-7,
      left = -1,
      right = -1
    for (let i = 0; i < n - 1; i++) {
      const a = path[i - 1] ?? -1,
        b = path[i]
      for (let j = i + 1; j < n; j++) {
        const c = path[j],
          d = path[j + 1] ?? -1
        const gain = cost(a, b) + cost(c, d) - cost(a, c) - cost(b, d)
        if (gain > best) {
          best = gain
          left = i
          right = j
        }
      }
    }
    if (left < 0) break
    while (left < right) {
      ;[path[left], path[right]] = [path[right], path[left]]
      left++
      right--
    }
  }
  return path
}

export function visualPath(frames: Frame[]): number[] {
  const n = frames.length,
    vectors = features(frames)
  const projected = n > 512 ? projections(vectors) : []
  const matrix = n <= 512 ? new Float64Array(n * n) : undefined
  const chains = new Chains(n)
  let endpoints = frames.map((_, i) => i)
  const activeBlocks = Array.from(frames[0].blocks.keys()).filter((j) =>
    frames.some((f) => f.blocks[j] !== frames[0].blocks[j])
  )
  while (chains.remaining > 1) {
    const edges: Edge[] = []
    const minVisual = new Float64Array(n).fill(Infinity)
    const minChanged = new Float64Array(n).fill(Infinity)
    for (const pair of candidatePairs(endpoints, n, projected)) {
      const a = Math.floor(pair / n),
        b = pair % n
      const v = vectors[a],
        u = vectors[b]
      let sum = 0,
        mismatches = 0
      for (let j = 0; j < v.length; j++) sum += (v[j] - u[j]) ** 2
      const blocksA = frames[a].blocks,
        blocksB = frames[b].blocks
      for (const j of activeBlocks) if (blocksA[j] !== blocksB[j]) mismatches++
      const visual = Math.sqrt(sum),
        changed = mismatches / Math.max(1, activeBlocks.length)
      minVisual[a] = Math.min(minVisual[a], visual)
      minVisual[b] = Math.min(minVisual[b], visual)
      minChanged[a] = Math.min(minChanged[a], changed)
      minChanged[b] = Math.min(minChanged[b], changed)
      edges.push({ a, b, visual, changed, cost: 0 })
    }
    const visualScale = Math.max(0.02, median(endpoints.map((i) => minVisual[i])))
    const changedScale = Math.max(0.02, median(endpoints.map((i) => minChanged[i])))
    for (const edge of edges) {
      edge.cost = edge.visual / visualScale + (2 * edge.changed) / changedScale
      if (matrix) matrix[edge.a * n + edge.b] = matrix[edge.b * n + edge.a] = edge.cost
    }
    edges.sort((a, b) => a.cost - b.cost || a.a - b.a || a.b - b.b)
    for (const { a, b } of edges) {
      chains.join(a, b)
      if (chains.remaining === 1) break
    }
    endpoints = endpoints.filter((i) => chains.links[i].length < 2)
  }
  const path = chains.walk()
  return matrix ? refine(path, matrix) : path
}
