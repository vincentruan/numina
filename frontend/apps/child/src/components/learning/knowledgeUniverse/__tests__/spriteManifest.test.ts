import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { inflateSync } from 'node:zlib'
import { UNIVERSE_SPRITES } from '../spriteManifest'
import type { UniverseSpriteEntry } from '../spriteManifest'

const assetRoot = resolve(__dirname, '../../../../../public/models/knowledge-universe')

interface RenderManifest {
  entries: Array<UniverseSpriteEntry & { prefixes?: string[] }>
}

function alphaCoverage(path: string): { opaque: number; transparent: number } {
  const data = readFileSync(path)
  expect(data.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  let offset = 8
  const chunks: Buffer[] = []
  let width = 0
  let height = 0
  while (offset < data.length) {
    const size = data.readUInt32BE(offset)
    const kind = data.toString('ascii', offset + 4, offset + 8)
    const chunk = data.subarray(offset + 8, offset + 8 + size)
    offset += 12 + size
    if (kind === 'IHDR') {
      width = chunk.readUInt32BE(0)
      height = chunk.readUInt32BE(4)
      expect(chunk[8]).toBe(8) // bit depth
      expect(chunk[9]).toBe(6) // RGBA colour type
      expect(chunk[12]).toBe(0) // no interlace
    } else if (kind === 'IDAT') {
      chunks.push(chunk)
    } else if (kind === 'IEND') {
      break
    }
  }
  expect(width).toBeGreaterThan(0)
  expect(height).toBeGreaterThan(0)
  const raw = inflateSync(Buffer.concat(chunks))
  const stride = width * 4
  let opaque = 0
  let transparent = 0
  let previous = Buffer.alloc(stride)
  let position = 0
  for (let y = 0; y < height; y += 1) {
    const filter = raw[position]
    position += 1
    const row = Buffer.from(raw.subarray(position, position + stride))
    position += stride
    for (let x = 0; x < stride; x += 1) {
      const left = x >= 4 ? row[x - 4] : 0
      const above = previous[x]
      const upperLeft = x >= 4 ? previous[x - 4] : 0
      if (filter === 1) row[x] = (row[x] + left) & 255
      else if (filter === 2) row[x] = (row[x] + above) & 255
      else if (filter === 3) row[x] = (row[x] + ((left + above) >> 1)) & 255
      else if (filter === 4) {
        const estimate = left + above - upperLeft
        const distances = [Math.abs(estimate - left), Math.abs(estimate - above), Math.abs(estimate - upperLeft)]
        const predictor = [left, above, upperLeft][distances.indexOf(Math.min(...distances))]
        row[x] = (row[x] + predictor) & 255
      }
    }
    for (let x = 3; x < stride; x += 4) {
      if (row[x] >= 200) opaque += 1
      else if (row[x] === 0) transparent += 1
    }
    previous = row
  }
  return { opaque: opaque / (width * height), transparent: transparent / (width * height) }
}

describe('generated prerendered sprites', () => {
  const renderManifest = JSON.parse(
    readFileSync(resolve(__dirname, '../../../../../public/models/knowledge-universe/sprites/manifest.json'), 'utf8'),
  ) as RenderManifest

  it('keeps runtime manifest ids in sync with the Blender render manifest', () => {
    expect(UNIVERSE_SPRITES.map((entry) => entry.id).sort()).toEqual(
      renderManifest.entries.map((entry) => entry.id).sort(),
    )
  })

  it('ships of hero globe and dedicated subject symbol sprites', () => {
    const ids = UNIVERSE_SPRITES.map((entry) => entry.id)
    expect(ids).toContain('hero-globe')
    for (const subject of [
      'chinese', 'mathematics', 'english', 'ethics_law',
      'art', 'pe_health', 'personal_social', 'information_technology',
    ]) {
      expect(ids).toContain(`subject-symbol-${subject}`)
    }
  })

  it('renders subject symbols as standalone icons rather than medallion discs', () => {
    const generator = readFileSync(
      resolve(__dirname, '../../../../../assets/knowledge-universe/build_sprites.py'),
      'utf8',
    )
    expect(generator).not.toContain('SubjectSymbol_')
    expect(generator).toContain('SubjectSymbolIcon_')
  })

  it('ships RGBA PNGs with non-trivial opaque and transparent coverage', () => {
    for (const entry of UNIVERSE_SPRITES) {
      const coverage = alphaCoverage(resolve(assetRoot, entry.image))
      expect(coverage.opaque).toBeGreaterThan(0.1)
      expect(coverage.transparent).toBeGreaterThan(0.1)
    }
  })
})
