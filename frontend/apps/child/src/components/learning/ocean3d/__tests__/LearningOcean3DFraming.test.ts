/** Regression: L1 ocean framing must be driven by domain nodes. */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const sourcePath = resolve(
  process.cwd(),
  'src/components/learning/ocean3d/KnowledgeOcean3D.vue',
)

describe('KnowledgeOcean3D L1 framing', () => {
  it('diveTo accepts an active-node target instead of a raw id', () => {
    const source = readFileSync(sourcePath, 'utf8')
    expect(source).toContain('diveTo: async (node: OceanNodeRef)')
  })

  it('frames L1 on the centroid of the active domain nodes', () => {
    const source = readFileSync(sourcePath, 'utf8')
    expect(source).toContain('const x = nodes.reduce((sum, node) => sum + node.x, 0) / nodes.length')
    expect(source).toContain('const z = nodes.reduce((sum, node) => sum + node.z, 0) / nodes.length')
  })
})
