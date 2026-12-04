import { describe, expect, it } from 'vitest'
import { buildingStage, masteryRatio } from '../CastleSceneBuilder'
import { modelSubject } from '../CastleModelAssets'
import type { CastleTower } from '@/api/learning'

function tower(mastered: number, total: number): CastleTower {
  return {
    subject: 'chinese',
    mastered_count: mastered,
    total_count: total,
    learning_count: 0,
    floors: [],
  } as unknown as CastleTower
}

describe('castle visual growth mapping', () => {
  it('maps mastery to the five visual stages without altering ratios', () => {
    expect(masteryRatio(tower(1, 4))).toBe(0.25)
    // Lv.1 hut (nothing mastered) → Lv.5 palace (>= 75% mastered)
    expect(buildingStage(tower(0, 4))).toBe(1)
    expect(buildingStage(tower(1, 4))).toBe(3)
    expect(buildingStage(tower(2, 4))).toBe(4)
    expect(buildingStage(tower(3, 4))).toBe(5)
  })

  it('gives a subject with its first mastered topic the cottage stage', () => {
    expect(buildingStage(tower(1, 100))).toBe(2)
  })

  it('handles empty subjects', () => {
    expect(masteryRatio(tower(0, 0))).toBe(0)
    expect(buildingStage(tower(0, 0))).toBe(1)
  })

  it('resolves taxonomy subjects to a modelled building key', () => {
    expect(modelSubject('math')).toBe('mathematics')
    expect(modelSubject('politics')).toBe('ethics_law')
    expect(modelSubject('chinese')).toBe('chinese')
    // Subjects without a bespoke model fall back to the procedural outpost.
    expect(modelSubject('physics')).toBeNull()
    expect(modelSubject('history')).toBeNull()
  })
})
