import { describe, expect, it, vi } from 'vitest'
vi.mock('@/api/practice', () => ({ listPracticeQuestions: vi.fn() }))
import { listPracticeQuestions } from '@/api/practice'
import {
  buildUniverseModel,
  loadIsland,
  loadDifficulties,
  loadPlanet,
  loadUniverseSummary,
  refreshUniverseSummary,
  resetUniverseLoaders,
  statusFor,
  type UniverseInput,
} from '../universeData'

function input(): UniverseInput {
  return {
    castle: {
      towers: [
        {
          subject: 'mathematics',
          mastered_count: 1,
          learning_count: 1,
          review_due_count: 0,
          total_count: 2,
          floors: [{ domain: 'Fractions', mastered_count: 1, learning_count: 1, review_due_count: 0, total_count: 2 }],
        },
        {
          subject: 'english',
          mastered_count: 0,
          learning_count: 0,
          review_due_count: 0,
          total_count: 1,
          floors: [{ domain: 'Vocabulary', mastered_count: 0, learning_count: 0, review_due_count: 0, total_count: 1 }],
        },
      ],
      windows: [],
      streak_days: 0,
    },
    topics: [
      { id: '10000000000000000001', subject: 'mathematics', domain: 'Fractions', name: 'Halves', name_zh: '二分之一', age_group: 'mid' },
      { id: '10000000000000000002', subject: 'mathematics', domain: 'Fractions', name: 'Thirds', name_zh: '三分之一', age_group: 'mid' },
      { id: '10000000000000000003', subject: 'english', domain: 'Vocabulary', name: 'Words', name_zh: '单词', age_group: 'mid' },
    ],
    progress: [
      { topic_id: '10000000000000000001', mastery_level: 'mastered', next_review_at: null },
      { topic_id: '10000000000000000002', mastery_level: 'learning', next_review_at: null },
    ],
    dependencies: [{ topic_id: '10000000000000000003', prerequisite_id: '10000000000000000001', strength: null }],
    bridges: [],
    clusters: [],
    questions: [
      { topic_id: '10000000000000000001', difficulty: 1 },
      { topic_id: '10000000000000000001', difficulty: 2 },
      { topic_id: '10000000000000000002', difficulty: 3 },
    ],
    recommendations: [],
  }
}

describe('buildUniverseModel', () => {
  it('creates one planet per castle tower instead of a hardcoded eight', () => {
    const model = buildUniverseModel(input())
    expect(model.subjects.map((s) => s.subject)).toEqual(['mathematics', 'english'])
  })

  it('groups topics by real domain and preserves snowflake ids as strings', () => {
    const model = buildUniverseModel(input())
    const domain = model.subjects[0].domains[0]
    expect(domain.domain).toBe('Fractions')
    expect(new Set(model.subjects[0].families[0].stages.flatMap((s) => s.topicIds))).toEqual(
      new Set(['10000000000000000001', '10000000000000000002']),
    )
  })

  it('derives stages from real question difficulty only', () => {
    const model = buildUniverseModel(input())
    expect(model.subjects[0].families[0].stages.map((s) => s.difficulty)).toEqual([1, 2, 3])
  })

  it('uses a single exploration stage when question metadata is absent', () => {
    const source = input()
    source.questions = []
    const model = buildUniverseModel(source)
    expect(model.subjects[0].families[0].stages.map((s) => s.difficulty)).toEqual([0])
  })

  it('adds one island for a new domain and one planet for a new subject', () => {
    const source = input()
    const model = buildUniverseModel(source)
    source.castle.towers[0].floors.push({ domain: 'Geometry', mastered_count: 0, learning_count: 0, review_due_count: 0, total_count: 0 })
    const next = buildUniverseModel(source)
    expect(next.subjects[0].families).toHaveLength(model.subjects[0].families.length + 1)
    source.castle.towers.push({ ...source.castle.towers[1], subject: 'science' })
    expect(buildUniverseModel(source).subjects).toHaveLength(3)
  })

  it('does not create extra islands for 1000 same-family topics', () => {
    const source = input()
    for (let i = 0; i < 1000; i += 1) {
      source.topics.push({ id: String(20000000000000000000n + BigInt(i)), subject: 'mathematics', domain: 'Fractions', name: 'Extra', name_zh: '额外', age_group: 'mid' })
    }
    expect(buildUniverseModel(source).subjects[0].families).toHaveLength(1)
  })
})

describe('statusFor', () => {
  it('marks unmet prerequisites as locked', () => {
    const source = input()
    expect(statusFor('10000000000000000003', source)).toBe('locked')
  })

  it('marks due reviews before mastery decay', () => {
    const source = input()
    source.progress[0].next_review_at = '2020-01-01T00:00:00Z'
    expect(statusFor('10000000000000000001', source)).toBe('review')
  })

  it('marks mastered topics without due review as mastered', () => {
    expect(statusFor('10000000000000000001', input())).toBe('mastered')
  })
})

describe('loadPlanet', () => {
  it('dedupes concurrent requests with the same key', async () => {
    resetUniverseLoaders()
    const loader = vi.fn(async () => input())
    const first = loadPlanet('mathematics', undefined, loader)
    const second = loadPlanet('mathematics', undefined, loader)
    await Promise.all([first, second])
    expect(loader).toHaveBeenCalledTimes(1)
  })
})

describe('loadUniverseSummary', () => {
  it('refetches after refreshUniverseSummary invalidates the cache', async () => {
    resetUniverseLoaders()
    const fixture = input()
    ;(window as unknown as { __universeFixture?: () => Promise<typeof fixture> }).__universeFixture = vi.fn(async () => fixture)
    await loadUniverseSummary()
    refreshUniverseSummary()
    await loadUniverseSummary()
    expect((window as unknown as { __universeFixture: ReturnType<typeof vi.fn> }).__universeFixture).toHaveBeenCalledTimes(2)
    delete (window as unknown as { __universeFixture?: () => Promise<typeof fixture> }).__universeFixture
    resetUniverseLoaders()
  })

})

describe('on-demand question metadata', () => {
  it('never issues more than 8 concurrent practice question requests', async () => {
    resetUniverseLoaders()
    const topics = Array.from({ length: 40 }, (_, index) => ({
      id: String(20000000000000000000n + BigInt(index)),
      subject: 'mathematics',
      domain: 'Fractions',
      name: 'Extra',
      name_zh: '额外',
      age_group: 'mid',
    }))

    let active = 0
    let peak = 0
    vi.mocked(listPracticeQuestions).mockImplementation(async () => {
      active += 1
      peak = Math.max(peak, active)
      await Promise.resolve()
      active -= 1
      return [{ difficulty: 1 }] as never
    })

    await loadDifficulties(topics)
    expect(listPracticeQuestions).toHaveBeenCalledTimes(40)
    expect(peak).toBeLessThanOrEqual(8)
    vi.mocked(listPracticeQuestions).mockReset()
  })

  it('loads real difficulties for one island and caches the result', async () => {
    resetUniverseLoaders()
    const fixture = input()
    ;(window as unknown as { __universeFixture?: () => Promise<typeof fixture> }).__universeFixture = vi.fn(async () => fixture)
    vi.mocked(listPracticeQuestions).mockImplementation(async (topicId) => [
      { difficulty: topicId === '10000000000000000001' ? 1 : 2 },
    ] as never)
    const first = await loadIsland('mathematics:Fractions')
    const second = await loadIsland('mathematics:Fractions')
    expect(first.questions.length).toBeGreaterThan(0)
    expect(second.questions).toEqual(first.questions)
    expect(listPracticeQuestions).toHaveBeenCalledTimes(0)
    delete (window as unknown as { __universeFixture?: () => Promise<typeof fixture> }).__universeFixture
    resetUniverseLoaders()
  })

  it('uses fixture-provided difficulty metadata without extra API calls', async () => {
    resetUniverseLoaders()
    const fixture = input()
    fixture.castle.towers[0].floors = ['Fractions', 'Geometry', 'Vocabulary', 'Measurement', 'Algebra', 'Data', 'Probability', 'Ratio'].map((domain) => ({
      domain, mastered_count: 0, learning_count: 0, review_due_count: 0, total_count: 1,
    }))
    ;(window as unknown as { __universeFixture?: () => Promise<typeof fixture> }).__universeFixture = vi.fn(async () => fixture)
    vi.mocked(listPracticeQuestions).mockResolvedValue([] as never)
    const result = await loadPlanet('mathematics')
    expect(result.questions.length).toBeGreaterThan(0)
    expect(listPracticeQuestions).toHaveBeenCalledTimes(0)
    delete (window as unknown as { __universeFixture?: () => Promise<typeof fixture> }).__universeFixture
    resetUniverseLoaders()
  })
})


