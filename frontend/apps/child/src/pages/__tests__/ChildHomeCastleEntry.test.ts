/** Regression: the home castle entry must expose the upgraded 3D route. */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const sourcePath = resolve(process.cwd(), 'src/pages/ChildHomePage.vue')

describe('ChildHomePage castle entry', () => {
  it('routes the castle card to the 3D castle page', () => {
    const source = readFileSync(sourcePath, 'utf8')
    expect(source).toContain("router.push('/learning?view=atlas')")
  })
})
