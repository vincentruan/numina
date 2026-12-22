import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  index: vi.fn(),
  progress: vi.fn(),
  batch: vi.fn(),
  dependencies: vi.fn(),
  detail: vi.fn(),
  questions: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
}))

vi.mock('@/api/learning', () => ({
  getTopicIndex: mocks.index,
  getMyLearningMapIndex: mocks.progress,
  getTopicsBatch: mocks.batch,
  getSubjectDependencies: mocks.dependencies,
  getTopicDetail: mocks.detail,
  sourceTaxonomyForLocale: (locale: string) => (locale === 'zh-CN' ? 'beijing' : 'os-taxonomy'),
}))
vi.mock('@/api/practice', () => ({ listPracticeQuestions: mocks.questions }))
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: mocks.push, replace: mocks.replace }),
}))
vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      key === 'knowledgeAtlas.difficulty'
        ? `difficulty ${params?.level}`
        : key === 'knowledgeAtlas.masteredCount'
          ? `${params?.mastered}/${params?.total}`
          : key,
    te: () => false,
    locale: { value: 'zh-CN' },
  }),
}))

import { resetKnowledgeAtlasCache, useKnowledgeAtlas } from './useKnowledgeAtlas'
import { ARTWORK_PATTERNS, artworkKeyFromLabel } from './artworkPatterns.mjs'
import { mountKnowledgeAtlas } from './runtime.mjs'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import enUS from '@/i18n/locales/en-US'
// Source assertion: vitest's CSS pipeline returns '' for a `.css?raw` import, so
// read the stylesheet directly (relative to this module) to assert the entry
// animation declarations.
const atlasCssSource = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'atlas.css'), 'utf8')
import { atlasLayout, clampScale, zoomAt } from './layout.mjs'
import {
  buildDomainSnapshot,
  buildStageSnapshot,
  buildSubjectSnapshot,
  buildTopicSnapshot,
  domainNodeId,
  resolveTopicKey,
  stageDifficulties,
  subjectKey,
} from './adapter'
import type { AtlasSnapshot } from './types'

const t = ((key: string, params?: Record<string, unknown>) =>
  key === 'knowledgeAtlas.difficulty'
    ? `difficulty ${params?.level}`
    : key === 'knowledgeAtlas.masteredCount'
      ? `${params?.mastered}/${params?.total}`
      : key === 'learning.domains.fractions'
        ? '分数'
        : key === 'learning.cluster.otherDomain'
          ? '其他'
          : key) as Parameters<typeof buildSubjectSnapshot>[1]

function topicRow(i: number, subject = 'mathematics') {
  return { id: `topic-${i}`, subject, domain: 'fractions', name: null, name_zh: `知识点 ${i}`, age_group: '6-12' }
}

function topicDetail(id: string) {
  return {
    id,
    topic_key: 'fraction',
    topic_type: 'knowledge',
    subject: 'mathematics',
    domain: 'fractions',
    name: id,
    name_zh: null,
    description: '',
    description_zh: null,
  }
}

/** Mounts on a real element in the jsdom-like environment; layout needs a size. */
function sizedHost(): HTMLElement {
  const host = document.createElement('div')
  Object.defineProperty(host, 'clientWidth', { value: 500 })
  Object.defineProperty(host, 'clientHeight', { value: 700 })
  document.body.append(host)
  return host
}

describe('Knowledge Atlas adapter (pure business mapping)', () => {
  it('maps stable taxonomy subject keys to artwork, and falls back for unknown ones', () => {
    expect(subjectKey('mathematics', 'Whatever')).toBe('math')
    expect(subjectKey('ethics_law', 'x')).toBe('ethics')
    expect(subjectKey('pe_health', 'x')).toBe('sports')
    // An unknown key falls back to the real display name only.
    expect(subjectKey('custom-subject', '美术')).toBe('art')
    // A truly unknown subject gets no artwork rather than another subject's art.
    expect(subjectKey('custom-subject', 'Robotics')).toBeUndefined()
  })

  it('uses one shared artwork pattern table for adapter and runtime labels', () => {
    expect(artworkKeyFromLabel('subject', 'pe_health')).toBe('sports')
    expect(artworkKeyFromLabel('topic', '乘法和除法')).toBe('integer')
    expect(ARTWORK_PATTERNS.subject).toBeDefined()
    expect(ARTWORK_PATTERNS.topic).toBeDefined()
  })

  it('keeps real labels and omits artwork for an unrecognised subject', () => {
    const snapshot = buildSubjectSnapshot([{ subject: 'robotics', displayName: '机器人', totalCount: 3, masteredCount: 0 }], t)
    expect(snapshot.nodes[0]).toMatchObject({ id: 'subject:robotics', label: '机器人', status: 'available' })
    expect(snapshot.nodes[0].artwork).toBeUndefined()
  })

  it('derives status from real counts and never invents progress for A', () => {
    const snapshot = buildSubjectSnapshot(
      [
        { subject: 'mathematics', displayName: '数学', totalCount: 3, masteredCount: 3 },
        { subject: 'english', displayName: '英语', totalCount: 0, masteredCount: 0 },
        { subject: 'art', displayName: '美术', totalCount: 4, masteredCount: 1 },
      ],
      t,
    )
    expect(snapshot.nodes.map((node) => node.status)).toEqual(['complete', 'locked', 'available'])
    // Subject mastery is not "completed of total", so the layer has no aggregate bar.
    expect(snapshot.progress).toBeUndefined()
    // Each node carries its real mastery ratio for the chip mini bar; nothing is fabricated.
    expect(snapshot.nodes.map((node) => node.progress)).toEqual([1, undefined, 0.25])
  })

  it('groups topics into real domains on B, in first-appearance order, with true counts', () => {
    const snapshot = buildDomainSnapshot(
      'mathematics',
      '数学',
      [
        { id: '11', displayName: '分数', domain: 'fractions', masteryLevel: 'mastered', topicKey: 'fraction' },
        { id: '12', displayName: '小数', domain: 'fractions', masteryLevel: 'available', topicKey: null },
        { id: '13', displayName: '比的化简', domain: null, masteryLevel: 'locked', topicKey: null },
      ],
      t,
    )
    // A topic without a domain joins the shared __other__ bucket.
    expect(snapshot.nodes.map((node) => node.id)).toEqual(['domain:fractions', 'domain:__other__'])
    expect(snapshot.nodes.map((node) => node.label)).toEqual(['分数', '其他'])
    // Counts come from the real rows; nothing is invented.
    expect(snapshot.nodes.map((node) => node.detail)).toEqual(['1/2', '0/1'])
    expect(snapshot.nodes.map((node) => node.progress)).toEqual([0.5, 0])
    expect(snapshot.nodes.map((node) => node.status)).toEqual(['available', 'available'])
    // Domain nodes reuse the parent subject's island art.
    expect(snapshot.nodes.every((node) => node.artwork === 'subject-math')).toBe(true)
    expect(snapshot.level).toBe('B')
    expect(snapshot.key).toBe('atlas:B:mathematics')
    expect(snapshot.subject).toBe('math')
    expect(snapshot.progress).toEqual({ done: 1, total: 3, label: 'knowledgeAtlas.topicProgress' })
  })

  it('keeps domain labels and omits artwork for an unrecognised subject', () => {
    const snapshot = buildDomainSnapshot(
      'robotics',
      '机器人',
      [{ id: 'r1', displayName: '舵机', domain: 'actuators', masteryLevel: 'available', topicKey: null }],
      t,
    )
    expect(snapshot.nodes[0]).toMatchObject({ id: 'domain:actuators', label: 'actuators' })
    expect(snapshot.nodes[0].artwork).toBeUndefined()
  })

  it('derives domain edges only between different, present domains', () => {
    const snapshot = buildDomainSnapshot(
      'mathematics',
      '数学',
      [
        { id: '11', displayName: '分数', domain: 'fractions', masteryLevel: 'mastered', topicKey: 'fraction' },
        { id: '14', displayName: '分数应用', domain: 'fractions', masteryLevel: 'available', topicKey: null },
        { id: '12', displayName: '小数', domain: 'decimals', masteryLevel: 'available', topicKey: null },
        { id: '13', displayName: '比的化简', domain: null, masteryLevel: 'locked', topicKey: null },
      ],
      t,
      [
        { source: 'topic:11', target: 'topic:14' }, // same domain — no domain edge
        { source: 'topic:11', target: 'topic:12' }, // fractions → decimals
        { source: 'topic:11', target: 'topic:13' }, // fractions → __other__
        { source: 'topic:12', target: 'topic:11' }, // the same pair again, reversed
        { source: 'topic:11', target: 'topic:99' }, // endpoint outside this snapshot
      ],
    )
    expect(snapshot.edges).toEqual([
      { source: 'domain:fractions', target: 'domain:decimals' },
      { source: 'domain:fractions', target: 'domain:__other__' },
    ])
  })

  it('keeps raw domain strings in node ids so they round-trip through the route', () => {
    expect(domainNodeId('Grammar & Punctuation')).toBe('domain:Grammar & Punctuation')
    expect(domainNodeId('__other__')).toBe('domain:__other__')
  })

  it('builds C with real topic IDs, locked/complete states and a true mastery count', () => {
    const snapshot = buildTopicSnapshot(
      'mathematics',
      '数学',
      [
        { id: '11', displayName: '分数', domain: 'fractions', masteryLevel: 'mastered', topicKey: 'fraction' },
        { id: '12', displayName: '小数', domain: null, masteryLevel: 'locked', topicKey: null },
        { id: '13', displayName: '比的化简', domain: null, masteryLevel: 'learning', topicKey: null },
      ],
      t,
      [{ source: 'topic:11', target: 'topic:13' }],
      'fractions',
    )
    expect(snapshot.level).toBe('C')
    expect(snapshot.key).toBe('atlas:C:mathematics:fractions')
    expect(snapshot.domain).toBe('fractions')
    expect(snapshot.nodes.map((node) => node.id)).toEqual(['topic:11', 'topic:12', 'topic:13'])
    expect(snapshot.nodes.map((node) => node.status)).toEqual(['complete', 'locked', 'available'])
    expect(snapshot.progress).toEqual({ done: 1, total: 3, label: 'knowledgeAtlas.topicProgress' })
    expect(snapshot.subject).toBe('math')
    // Stays in curriculum order; nothing is re-sorted.
    expect(snapshot.nodes.map((node) => node.label)).toEqual(['分数', '小数', '比的化简'])
  })

  it('creates one stage per difficulty that really exists, including a single stage', () => {
    const questions = [
      { id: 'q1', difficulty: 1 },
      { id: 'q1b', difficulty: 1 },
      { id: 'q2', difficulty: 3 },
      { id: 'bad', difficulty: 9 },
      { id: 'bad2', difficulty: 1.5 },
    ]
    expect(stageDifficulties(questions)).toEqual([1, 3])
    const multi = buildStageSnapshot('55', '分数', 'math', 'fraction', questions, 3, 'available', t)
    expect(multi.level).toBe('D')
    expect(multi.key).toBe('atlas:D:55')
    expect(multi.nodes.map((node) => [node.id, node.label])).toEqual([
      ['stage:55:1', 'difficulty 1'],
      ['stage:55:3', 'difficulty 3'],
    ])
    expect(multi.selectedId).toBe('stage:55:3')
    expect(multi.canChallenge).toBe(true)

    const single = buildStageSnapshot('55', '分数', 'math', 'fraction', [{ id: 'q1', difficulty: 1 }], null, 'available', t)
    // One difficulty → exactly one building; no invented 基础/进阶/挑战 trio.
    expect(single.nodes).toHaveLength(1)
    expect(single.selectedId).toBeUndefined()
    expect(single.canChallenge).toBe(true)
  })

  it('refuses a challenge for a locked topic or when the question bank is empty', () => {
    const locked = buildStageSnapshot('55', '分数', 'math', 'fraction', [{ id: 'q1', difficulty: 1 }], 1, 'locked', t)
    expect(locked.nodes[0].status).toBe('locked')
    expect(locked.canChallenge).toBe(false)
    expect(locked.selectedId).toBeUndefined()

    const empty = buildStageSnapshot('55', '分数', 'math', 'fraction', [], null, 'available', t)
    expect(empty.nodes).toHaveLength(0)
    expect(empty.canChallenge).toBe(false)
  })

  it('resolves the teaching prop from real topic metadata, falling back to the subject', () => {
    expect(resolveTopicKey('fraction', '分数')).toBe('fraction')
    expect(resolveTopicKey(null, '百分数')).toBe('percent')
    // Real arithmetic topic names spell the operation out.
    expect(resolveTopicKey(null, '乘法和除法应用题')).toBe('integer')
    expect(resolveTopicKey(null, '加法和减法（7岁以上）')).toBe('integer')
    expect(resolveTopicKey(null, '宇宙探索')).toBeUndefined()
  })
})

describe('Knowledge Atlas data loading and route races', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetKnowledgeAtlasCache()
    mocks.index.mockResolvedValue([topicRow(0), topicRow(1), topicRow(2)])
    mocks.progress.mockResolvedValue([
      { topic_id: 'topic-0', mastery_level: 'locked', next_review_at: null },
      { topic_id: 'topic-1', mastery_level: 'mastered', next_review_at: null },
      { topic_id: 'topic-2', mastery_level: 'available', next_review_at: null },
    ])
    mocks.dependencies.mockResolvedValue([])
    mocks.batch.mockImplementation(async (batch: string[]) => batch.map(topicDetail))
    mocks.questions.mockResolvedValue([
      { id: 'q1', difficulty: 1 },
      { id: 'q2', difficulty: 3 },
    ])
  })

  it('shows real subjects on A with no fabricated progress', async () => {
    const atlas = useKnowledgeAtlas()
    atlas.syncFromQuery({})
    await atlas.reload()
    const snapshot = atlas.snapshot.value
    expect(snapshot.level).toBe('A')
    expect(snapshot.nodes.map((node) => node.id)).toEqual(['subject:mathematics'])
    // 1 of 3 topics mastered is not "complete".
    expect(snapshot.nodes[0].status).toBe('available')
    expect(snapshot.progress).toBeUndefined()
    expect(atlas.topicIndex.value.map((row) => row.id)).toEqual(['topic-0', 'topic-1', 'topic-2'])
  })

  it('resolves a topic-only deep link to its real subject/domain and level D', async () => {
    mocks.index.mockResolvedValue([
      topicRow(0),
      { ...topicRow(1), domain: '' },
      topicRow(2),
    ])
    const atlas = useKnowledgeAtlas()
    atlas.syncFromQuery({ subject: 'mathematics', topic: 'topic-2' })
    await atlas.reload()
    expect(atlas.level.value).toBe('D')
    expect(atlas.currentSubject.value).toBe('mathematics')
    expect(atlas.currentDomain.value).toBe('fractions')
    expect(atlas.snapshot.value.nodes.map((node) => node.id)).toEqual(['stage:topic-2:1', 'stage:topic-2:3'])

    const noSubject = useKnowledgeAtlas()
    noSubject.syncFromQuery({ topic: 'topic-2' })
    await noSubject.reload()
    expect(noSubject.level.value).toBe('D')
    expect(noSubject.currentSubject.value).toBe('mathematics')
    expect(noSubject.currentDomain.value).toBe('fractions')

    const other = useKnowledgeAtlas()
    other.syncFromQuery({ topic: 'topic-1' })
    await other.reload()
    expect(other.level.value).toBe('D')
    expect(other.currentSubject.value).toBe('mathematics')
    expect(other.currentDomain.value).toBe('__other__')
    expect(other.snapshot.value.key).toBe('atlas:D:topic-1')

    // A stage-only change on a fully located topic must still reach level D.
    // The page does not reload for it (nothing else changed), so the snapshot has
    // to reflect the new stage from syncFromQuery alone.
    const staged = useKnowledgeAtlas()
    staged.syncFromQuery({ subject: 'mathematics', domain: 'fractions', topic: 'topic-2' })
    await staged.reload()
    staged.syncFromQuery({ subject: 'mathematics', domain: 'fractions', topic: 'topic-2', stage: '3' })
    expect(staged.level.value).toBe('D')
    expect(staged.snapshot.value.selectedId).toBe('stage:topic-2:3')
  })

  it('corrects stale ancestors in a fully specified topic query from the index', async () => {
    mocks.index.mockResolvedValue([
      topicRow(0),
      { ...topicRow(1), domain: '' },
      topicRow(2),
    ])
    const atlas = useKnowledgeAtlas()
    atlas.syncFromQuery({ subject: 'mathematics', domain: 'fractions', topic: 'topic-1' })
    await atlas.reload()
    expect(atlas.level.value).toBe('D')
    expect(atlas.currentSubject.value).toBe('mathematics')
    expect(atlas.currentDomain.value).toBe('__other__')
    // The taxonomy index has the real name_zh for the corrected row.
    expect(atlas.topicIndex.value.find((row) => row.id === 'topic-1')?.name_zh).toBe('知识点 1')
    expect(atlas.locationQuery()).toEqual({ subject: 'mathematics', domain: '__other__', topic: 'topic-1' })
    // A stage-only change on the corrected location must not re-introduce stale ancestors.
    expect(atlas.syncFromQuery({ subject: 'mathematics', domain: 'fractions', topic: 'topic-1', stage: '3' })).toBe(false)
    expect(atlas.currentDomain.value).toBe('__other__')
  })

  it('reports a bare-topic query as unchanged once the index has resolved it', async () => {
    // A second syncFromQuery for the same `?new=` query must not look like a
    // location change, or the page starts a redundant full reload.
    const atlas = useKnowledgeAtlas()
    expect(atlas.syncFromQuery({ topic: 'topic-2' })).toBe(true)
    await atlas.reload()
    expect(atlas.syncFromQuery({ topic: 'topic-2' })).toBe(false)
    // The resolved location is what the page normalises the URL to.
    expect(atlas.locationQuery()).toEqual({ subject: 'mathematics', domain: 'fractions', topic: 'topic-2' })
    // A genuinely different location still reports a change.
    expect(atlas.syncFromQuery({ topic: 'topic-1' })).toBe(true)
  })

  it('navigates A → B → C → D with real IDs and real states', async () => {
    const atlas = useKnowledgeAtlas()
    atlas.syncFromQuery({ subject: 'mathematics' })
    await atlas.reload()

    expect(atlas.level.value).toBe('B')
    expect(atlas.snapshot.value.level).toBe('B')
    expect(atlas.snapshot.value.nodes.map((node) => node.id)).toEqual(['domain:fractions'])
    // B counts the real topics behind the domain, not a fabricated score.
    expect(atlas.snapshot.value.nodes[0].detail).toBe('1/3')
    expect(atlas.snapshot.value.progress).toEqual({ done: 1, total: 3, label: 'knowledgeAtlas.topicProgress' })

    atlas.syncFromQuery({ subject: 'mathematics', domain: 'fractions' })
    await atlas.reload()
    expect(atlas.level.value).toBe('C')
    expect(atlas.snapshot.value.level).toBe('C')
    expect(atlas.snapshot.value.domain).toBe('fractions')
    expect(atlas.snapshot.value.nodes.map((node) => [node.id, node.status])).toEqual([
      ['topic:topic-0', 'locked'],
      ['topic:topic-1', 'complete'],
      ['topic:topic-2', 'available'],
    ])
    expect(atlas.snapshot.value.progress).toEqual({ done: 1, total: 3, label: 'knowledgeAtlas.topicProgress' })

    atlas.syncFromQuery({ subject: 'mathematics', domain: 'fractions', topic: 'topic-2' })
    await atlas.reload()
    expect(atlas.level.value).toBe('D')
    expect(atlas.snapshot.value.level).toBe('D')
    expect(atlas.snapshot.value.key).toBe('atlas:D:topic-2')
    expect(atlas.snapshot.value.nodes.map((node) => node.id)).toEqual(['stage:topic-2:1', 'stage:topic-2:3'])
    expect(mocks.questions).toHaveBeenCalledWith('topic-2')
  })

  it('builds B domains from distinct rows including the __other__ bucket', async () => {
    mocks.index.mockResolvedValue([
      topicRow(0),
      { ...topicRow(1), domain: '' },
      { ...topicRow(2), domain: null },
    ])
    const atlas = useKnowledgeAtlas()
    atlas.syncFromQuery({ subject: 'mathematics' })
    await atlas.reload()
    expect(atlas.snapshot.value.nodes.map((node) => node.id)).toEqual(['domain:fractions', 'domain:__other__'])
    expect(atlas.snapshot.value.nodes[1].label).toBe('learning.cluster.otherDomain')
    // The shared bucket contains both no-domain rows.
    expect(atlas.snapshot.value.progress).toEqual({ done: 1, total: 3, label: 'knowledgeAtlas.topicProgress' })

    atlas.syncFromQuery({ subject: 'mathematics', domain: '__other__' })
    await atlas.reload()
    expect(atlas.currentDomain.value).toBe('__other__')
    expect(atlas.snapshot.value.domain).toBe('__other__')
    expect(atlas.snapshot.value.nodes.map((node) => node.id)).toEqual(['topic:topic-1', 'topic:topic-2'])
    expect(atlas.snapshot.value.progress).toEqual({ done: 1, total: 2, label: 'knowledgeAtlas.topicProgress' })
  })

  it('round-trips a raw domain string through the route into the snapshot', async () => {
    mocks.index.mockResolvedValue([
      { ...topicRow(0), domain: 'Grammar & Punctuation' },
      topicRow(1),
    ])
    const atlas = useKnowledgeAtlas()
    atlas.syncFromQuery({ subject: 'mathematics', domain: 'Grammar & Punctuation' })
    await atlas.reload()
    expect(atlas.currentDomain.value).toBe('Grammar & Punctuation')
    expect(atlas.snapshot.value.domain).toBe('Grammar & Punctuation')
    expect(atlas.snapshot.value.nodes.map((node) => node.id)).toEqual(['topic:topic-0'])
    expect(atlas.snapshot.value.progress).toEqual({ done: 0, total: 1, label: 'knowledgeAtlas.topicProgress' })
  })

  it('filters C topics to the selected domain only', async () => {
    mocks.index.mockResolvedValue([
      topicRow(0),
      { ...topicRow(1), domain: 'Addition' },
      { ...topicRow(2), domain: 'Addition' },
    ])
    const atlas = useKnowledgeAtlas()
    atlas.syncFromQuery({ subject: 'mathematics', domain: 'Addition' })
    await atlas.reload()
    expect(atlas.snapshot.value.key).toBe('atlas:C:mathematics:Addition')
    expect(atlas.snapshot.value.nodes.map((node) => node.id)).toEqual(['topic:topic-1', 'topic:topic-2'])
    expect(atlas.snapshot.value.progress).toEqual({ done: 1, total: 2, label: 'knowledgeAtlas.topicProgress' })
  })

  it('rejects locked, cross-layer and hidden-stage activation', async () => {
    const atlas = useKnowledgeAtlas()
    atlas.syncFromQuery({ subject: 'mathematics' })
    await atlas.reload()

    atlas.activate('topic:topic-2') // a C-layer id while on B
    atlas.activate('stage:topic-1:1') // a D-layer id while on B
    expect(mocks.push).not.toHaveBeenCalled()

    atlas.activate('domain:fractions')
    expect(mocks.push).toHaveBeenCalledWith({
      path: '/learning',
      query: { view: 'atlas', subject: 'mathematics', domain: 'fractions' },
    })

    mocks.push.mockClear()
    atlas.syncFromQuery({ subject: 'mathematics', domain: 'fractions' })
    await atlas.reload()
    atlas.activate('domain:fractions') // a B-layer id while on C
    atlas.activate('stage:topic-1:1') // a D-layer id while on C
    atlas.activate('topic:topic-0') // locked
    expect(mocks.push).not.toHaveBeenCalled()

    atlas.activate('topic:topic-2')
    expect(mocks.push).toHaveBeenCalledWith({
      path: '/learning',
      query: { view: 'atlas', subject: 'mathematics', domain: 'fractions', topic: 'topic-2' },
    })
  })

  it('starts the real practice route only for the selected, real stage', async () => {
    const atlas = useKnowledgeAtlas()
    atlas.syncFromQuery({ subject: 'mathematics', domain: 'fractions', topic: 'topic-2', stage: '1' })
    await atlas.reload()

    expect(atlas.snapshot.value.selectedId).toBe('stage:topic-2:1')
    // Not the selected stage.
    atlas.challenge('stage:topic-2:3')
    expect(mocks.push).not.toHaveBeenCalled()
    // A stage id from another topic.
    atlas.challenge('stage:topic-1:1')
    expect(mocks.push).not.toHaveBeenCalled()

    atlas.challenge('stage:topic-2:1')
    expect(mocks.push).toHaveBeenCalledWith({
      name: 'PracticeSession',
      params: { topicId: 'topic-2' },
      query: { mode: 'practice' },
    })
  })

  it('ignores an invalid stage deep-link instead of rendering a phantom stage', async () => {
    const atlas = useKnowledgeAtlas()
    atlas.syncFromQuery({ subject: 'mathematics', domain: 'fractions', topic: 'topic-2', stage: '999' })
    await atlas.reload()
    expect(atlas.snapshot.value.nodes.map((node) => node.id)).toEqual(['stage:topic-2:1', 'stage:topic-2:3'])
    expect(atlas.snapshot.value.selectedId).toBe('stage:topic-2:1')
  })

  it('refuses a challenge on a locked topic even if given a valid-looking id', async () => {
    const atlas = useKnowledgeAtlas()
    atlas.syncFromQuery({ subject: 'mathematics', domain: 'fractions', topic: 'topic-0', stage: '1' })
    await atlas.reload()
    expect(atlas.snapshot.value.canChallenge).toBe(false)
    expect(atlas.snapshot.value.selectedId).toBeUndefined()
    atlas.challenge('stage:topic-0:1')
    expect(mocks.push).not.toHaveBeenCalled()
  })

  it('ignores a late response from a superseded location', async () => {
    const atlas = useKnowledgeAtlas()
    // Reach C first so topic details are cached and only the question list is slow.
    atlas.syncFromQuery({ subject: 'mathematics', domain: 'fractions' })
    await atlas.reload()

    // Entering topic-2 asks for its question list; hold that response.
    let release!: (value: unknown) => void
    mocks.questions.mockImplementationOnce(() => new Promise((resolve) => { release = resolve }))
    atlas.syncFromQuery({ subject: 'mathematics', domain: 'fractions', topic: 'topic-2' })
    const slow = atlas.reload()
    for (let i = 0; i < 20; i++) await Promise.resolve()
    expect(atlas.loading.value).toBe(true)

    // Move to another topic before the slow response lands.
    atlas.syncFromQuery({ subject: 'mathematics', domain: 'fractions', topic: 'topic-1' })
    mocks.questions.mockResolvedValueOnce([{ id: 'current', difficulty: 4 }])
    await atlas.reload()
    expect(atlas.snapshot.value.nodes.map((node) => node.id)).toEqual(['stage:topic-1:4'])

    // Only now does the stale request settle.
    release([{ id: 'stale', difficulty: 2 }])
    await slow
    // The stale stage list must not overwrite the current topic.
    expect(atlas.snapshot.value.nodes.map((node) => node.id)).toEqual(['stage:topic-1:4'])
    expect(atlas.loading.value).toBe(false)
  })

  it('reports an error and recovers on retry', async () => {
    mocks.index.mockRejectedValueOnce(new Error('offline'))
    const atlas = useKnowledgeAtlas()
    atlas.syncFromQuery({})
    await atlas.reload()
    expect(atlas.error.value).toBe('knowledgeAtlas.loadError')
    expect(atlas.snapshot.value.error).toBe('knowledgeAtlas.loadError')

    await atlas.reload()
    expect(atlas.error.value).toBe('')
    expect(atlas.snapshot.value.nodes).toHaveLength(1)
  })

  it('falls back to the taxonomy that actually holds the child progress rows', async () => {
    // The locale default (beijing) has no topic in common with the progress rows,
    // which are keyed by os-taxonomy IDs — as happens when the plan language and
    // the UI locale disagree. The atlas must follow the progress taxonomy.
    const osIndex = [
      { id: 'os-1', subject: 'science', domain: 'space', name: 'Space', name_zh: null, age_group: '6-12' },
      { id: 'os-2', subject: 'science', domain: 'space', name: 'Earth', name_zh: null, age_group: '6-12' },
    ]
    mocks.index.mockImplementation(async (taxonomy?: string) =>
      taxonomy === 'os-taxonomy' ? osIndex : [topicRow(0)],
    )
    mocks.progress.mockResolvedValue([
      { topic_id: 'os-1', mastery_level: 'mastered', next_review_at: null },
    ])
    mocks.batch.mockImplementation(async (batch: string[]) =>
      batch.map((id) => ({ ...topicDetail(id), subject: 'science' })),
    )

    const atlas = useKnowledgeAtlas()
    atlas.syncFromQuery({})
    await atlas.reload()
    expect(atlas.snapshot.value.nodes.map((node) => node.id)).toEqual(['subject:science'])
    // The mastered ratio from the os-taxonomy progress row is reflected.
    expect(atlas.snapshot.value.nodes[0].progress).toBe(0.5)

    // Deeper layers ask for details under the same taxonomy.
    atlas.syncFromQuery({ subject: 'science' })
    await atlas.reload()
    expect(atlas.snapshot.value.nodes.map((node) => node.id)).toEqual(['domain:space'])

    atlas.syncFromQuery({ subject: 'science', domain: 'space', topic: 'os-1' })
    await atlas.reload()
    expect(mocks.batch).toHaveBeenCalledWith(['os-1', 'os-2'], 'os-taxonomy')
    expect(mocks.dependencies).toHaveBeenCalledWith('science', 'os-taxonomy')
    // B and C cached the topic details, so D does not need another /topics/{id} call.
    expect(mocks.detail).not.toHaveBeenCalledWith('os-1', 'beijing')
    expect(atlas.snapshot.value.level).toBe('D')
  })

  it('keeps the locale taxonomy when the child has no progress yet', async () => {
    mocks.index.mockImplementation(async (taxonomy?: string) =>
      taxonomy === 'os-taxonomy' ? [topicRow(9, 'science')] : [topicRow(0)],
    )
    mocks.progress.mockResolvedValue([])

    const atlas = useKnowledgeAtlas()
    atlas.syncFromQuery({})
    await atlas.reload()
    expect(atlas.snapshot.value.nodes.map((node) => node.id)).toEqual(['subject:mathematics'])
  })

  it('reuses cached taxonomy detail and question lists across atlas instances', async () => {
    const first = useKnowledgeAtlas()
    first.syncFromQuery({ subject: 'mathematics', domain: 'fractions', topic: 'topic-2', stage: '1' })
    await first.reload()
    const callsAfterFirst = {
      batch: mocks.batch.mock.calls.length,
      detail: mocks.detail.mock.calls.length,
      questions: mocks.questions.mock.calls.length,
    }
    expect(callsAfterFirst.batch).toBeGreaterThan(0)
    // batch-loaded details cover the topic, so no separate detail fetch is needed.
    expect(callsAfterFirst.detail).toBe(0)
    expect(callsAfterFirst.questions).toBe(1)

    const second = useKnowledgeAtlas()
    second.syncFromQuery({ subject: 'mathematics', domain: 'fractions', topic: 'topic-2', stage: '1' })
    await second.reload()
    expect(mocks.batch.mock.calls.length).toBe(callsAfterFirst.batch)
    expect(mocks.detail.mock.calls.length).toBe(callsAfterFirst.detail)
    expect(mocks.questions.mock.calls.length).toBe(callsAfterFirst.questions)
    expect(second.snapshot.value.nodes.map((node) => node.id)).toEqual([
      'stage:topic-2:1',
      'stage:topic-2:3',
    ])
  })

  it('chunks large topic batches to stay below proxy URL limits', async () => {
    mocks.index.mockResolvedValue(Array.from({ length: 250 }, (_, i) => topicRow(i)))
    mocks.progress.mockResolvedValue([])
    const atlas = useKnowledgeAtlas()
    atlas.syncFromQuery({ subject: 'mathematics' })
    await atlas.reload()
    for (const [batch] of mocks.batch.mock.calls) expect(batch.length).toBeLessThanOrEqual(100)
    expect(atlas.snapshot.value.nodes).toHaveLength(1)

    // The domain level opens to the full topic list, still in curriculum order.
    atlas.syncFromQuery({ subject: 'mathematics', domain: 'fractions' })
    await atlas.reload()
    expect(atlas.snapshot.value.nodes).toHaveLength(250)
  })
})

describe('Knowledge Atlas DOM runtime', () => {
  it('ignores non-primary clicks so context menus cannot activate nodes', () => {
    const host = sizedHost()
    const activate = vi.fn()
    const controller = mountKnowledgeAtlas(
      host,
      {
        key: 'A:1',
        level: 'A',
        title: '学科',
        nodes: [{ id: 'subject:mathematics', label: '数学', status: 'available' }],
      },
      { activate, challenge: vi.fn() },
    )
    host.querySelector<HTMLElement>('[data-action="node"]')?.dispatchEvent(
      new MouseEvent('click', { button: 2, bubbles: true }),
    )
    expect(activate).not.toHaveBeenCalled()
    host.querySelector<HTMLElement>('[data-action="node"]')?.click()
    expect(activate).toHaveBeenCalledWith('subject:mathematics')
    controller.destroy()
  })

  it('renders labels as text, never as HTML, and reuses the illustrated DOM on status-only updates', () => {
    const host = sizedHost()
    const base: AtlasSnapshot = {
      key: 'D:1',
      level: 'D',
      title: '分数',
      subject: 'math',
      topic: 'fraction',
      nodes: [{ id: 's1', label: '<img src=x onerror=alert(1)>分数', status: 'available' }],
      selectedId: 's1',
      canChallenge: true,
    }
    const controller = mountKnowledgeAtlas(host, base, { activate: vi.fn(), challenge: vi.fn() })
    expect(host.querySelectorAll('canvas')).toHaveLength(0)
    expect(host.querySelector('img')).toBeNull()
    expect(host.querySelector('[data-id="s1"] .nka-node-name')?.textContent).toBe(
      '<img src=x onerror=alert(1)>分数',
    )

    const svgBefore = host.querySelector('.nka-world-art svg')
    host.querySelector<HTMLElement>('[data-action="challenge"]')?.click()
    controller.update({ ...base, selectedId: 's1', canChallenge: false })
    // Same <svg> element: the artwork was not rebuilt for a state-only change.
    expect(host.querySelector('.nka-world-art svg')).toBe(svgBefore)
    expect(host.querySelector<HTMLButtonElement>('[data-action="challenge"]')?.disabled).toBe(true)
    controller.destroy()
  })

  it('does not fire a challenge for a hidden or locked stage, and only once per click', () => {
    const host = sizedHost()
    const challenge = vi.fn()
    const controller = mountKnowledgeAtlas(
      host,
      {
        key: 'D:1',
        level: 'D',
        title: '分数',
        nodes: [
          { id: 's1', label: '基础', status: 'complete' },
          { id: 's2', label: '进阶', status: 'available' },
          { id: 's3', label: '挑战', status: 'locked' },
        ],
        selectedId: 's2',
        canChallenge: true,
      },
      { activate: vi.fn(), challenge },
    )
    expect(host.querySelectorAll('[data-action="node"]')).toHaveLength(3)
    expect(host.querySelector<HTMLButtonElement>('[data-id="s3"]')?.disabled).toBe(true)
    host.querySelector<HTMLElement>('[data-action="challenge"]')?.click()
    expect(challenge).toHaveBeenCalledTimes(1)
    expect(challenge).toHaveBeenCalledWith('s2')
    controller.destroy()
    host.remove()
  })

  it('emits no challenge while loading or in error, and surfaces retry', () => {
    const host = sizedHost()
    const challenge = vi.fn()
    const retry = vi.fn()
    const controller = mountKnowledgeAtlas(
      host,
      { key: 'D:1', level: 'D', title: '分数', nodes: [{ id: 's1', label: 'x', status: 'available' }], selectedId: 's1', canChallenge: true, loading: true },
      { activate: vi.fn(), challenge, retry },
    )
    expect(host.querySelector('[data-action="challenge"]')).toBeNull()
    controller.update({ key: 'D:1', level: 'D', title: '分数', nodes: [], error: 'boom' })
    host.querySelector<HTMLElement>('[data-action="retry"]')?.click()
    expect(retry).toHaveBeenCalledTimes(1)
    controller.destroy()
    host.remove()
  })

  it('paginates a 4+ stage level three per page and keeps the real stage ids', () => {
    const host = sizedHost()
    const activate = vi.fn()
    const controller = mountKnowledgeAtlas(
      host,
      {
        key: 'atlas:D:topic-1',
        level: 'D',
        title: '分数',
        subject: 'math',
        topic: 'fraction',
        nodes: [1, 2, 3, 4, 5].map((i) => ({ id: `stage:topic-1:${i}`, label: `难度 ${i}`, status: 'available' })),
        selectedId: 'stage:topic-1:1',
        canChallenge: true,
      },
      { activate, challenge: vi.fn() },
    )
    const ids = () => Array.from(host.querySelectorAll<HTMLElement>('[data-action="node"]')).map((b) => b.dataset.id)
    expect(ids()).toEqual(['stage:topic-1:1', 'stage:topic-1:2', 'stage:topic-1:3'])
    expect(host.querySelector('.nka-pages')).not.toBeNull()
    host.querySelector<HTMLElement>('[data-action="next"]')?.click()
    expect(ids()).toEqual(['stage:topic-1:4', 'stage:topic-1:5'])
    expect(activate).not.toHaveBeenCalled()
    host.querySelector<HTMLElement>('[data-id="stage:topic-1:4"]')?.click()
    expect(activate).toHaveBeenCalledWith('stage:topic-1:4')
    controller.destroy()
    host.remove()
  })

  it('renders three or fewer stages on a single page with no pager', () => {
    const host = sizedHost()
    const controller = mountKnowledgeAtlas(
      host,
      {
        key: 'atlas:D:topic-2',
        level: 'D',
        title: '小数',
        nodes: [1, 2, 3].map((i) => ({ id: `stage:topic-2:${i}`, label: `难度 ${i}`, status: 'available' })),
      },
      { activate: vi.fn(), challenge: vi.fn() },
    )
    expect(
      Array.from(host.querySelectorAll<HTMLElement>('[data-action="node"]')).map((b) => b.dataset.id),
    ).toEqual([
      'stage:topic-2:1',
      'stage:topic-2:2',
      'stage:topic-2:3',
    ])
    expect(host.querySelector('.nka-pages')).toBeNull()
    controller.destroy()
    host.remove()
  })

  it('gives each mounted instance unique SVG gradient ids and cleans up on destroy', () => {
    const a = sizedHost()
    const b = sizedHost()
    const snapshot: AtlasSnapshot = { key: 'A', level: 'A', title: '宇宙', nodes: [{ id: 'm', label: '数学', artwork: 'subject-math', status: 'available' }] }
    const ca = mountKnowledgeAtlas(a, snapshot, { activate: vi.fn(), challenge: vi.fn() })
    const cb = mountKnowledgeAtlas(b, snapshot, { activate: vi.fn(), challenge: vi.fn() })
    const ids = (root: HTMLElement) => Array.from(root.querySelectorAll('[id]')).map((el) => el.id).filter((id) => id.startsWith('ka_'))
    expect(ids(a).length).toBeGreaterThan(0)
    expect(ids(a).some((id) => ids(b).includes(id))).toBe(false)
    expect(a.innerHTML).not.toContain('__P__')
    ca.destroy()
    cb.destroy()
    expect(a.querySelector('.nka-content')).toBeNull()
    expect(a.classList.contains('nka-root')).toBe(false)
    a.remove()
    b.remove()
  })

  it('keeps the point under the cursor fixed when zooming (pure helper)', () => {
    const out = zoomAt({ x: 0, y: 0, scale: 1 }, 2, 100, 100)
    expect(out.scale).toBe(2)
    expect(out.x).toBe(-100)
    expect(out.y).toBe(-100)
  })

  it('clamps camera scale to the supported range', () => {
    expect(clampScale(99)).toBe(2.2)
    expect(clampScale(0.01)).toBe(0.6)
    expect(clampScale(1)).toBe(1)
  })

  it('does not activate a node after a drag past the pan threshold, but a plain click still does', () => {
    const host = sizedHost()
    const activate = vi.fn()
    const onInteract = vi.fn()
    const controller = mountKnowledgeAtlas(
      host,
      { key: 'C:pan', level: 'C', title: 't', nodes: [{ id: 'topic:1', label: '甲', status: 'available' }] },
      { activate, challenge: vi.fn(), onInteract },
    )
    const fire = (type: string, init: Record<string, unknown>) =>
      host.dispatchEvent(new PointerEvent(type, { bubbles: true, ...init }))
    const node = host.querySelector<HTMLElement>('[data-action="node"]')!
    fire('pointerdown', { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 })
    fire('pointermove', { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, clientX: 20, clientY: 20 })
    fire('pointerup', { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, clientX: 20, clientY: 20 })
    expect(activate).not.toHaveBeenCalled()
    expect(onInteract).toHaveBeenCalledTimes(1)
    // The drag's release click is still swallowed by the camera, so it must not
    // activate the node it lands on (this is what guards against a regression).
    node.click()
    expect(activate).not.toHaveBeenCalled()
    // A fresh click gesture (its own pointerdown resets the drag suppression)
    // on a node still activates it.
    node.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 2, pointerType: 'mouse', isPrimary: true, button: 0 }))
    node.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 2, pointerType: 'mouse', isPrimary: true, button: 0 }))
    node.click()
    expect(activate).toHaveBeenCalledWith('topic:1')
    controller.destroy()
    host.remove()
  })

  it('zooms through the controller, reports zoom changes, and resets to identity', () => {
    const host = sizedHost()
    const onZoom = vi.fn()
    const onInteract = vi.fn()
    const controller = mountKnowledgeAtlas(
      host,
      { key: 'C:z', level: 'C', title: 't', nodes: [{ id: 'topic:1', label: '甲' }, { id: 'topic:2', label: '乙' }] },
      { activate: vi.fn(), challenge: vi.fn(), onZoom, onInteract },
    )
    const camera = host.querySelector<HTMLElement>('.nka-camera')
    expect(camera).not.toBeNull()
    expect(camera!.style.transform).toMatch(/scale\(1\)$/)
    controller.zoomBy(1.5)
    expect(camera!.style.transform).toMatch(/scale\(1\.5\)/)
    expect(onZoom).toHaveBeenCalled()
    controller.resetCamera()
    expect(camera!.style.transform).toMatch(/scale\(1\)$/)
    controller.destroy()
    host.remove()
  })

  it('lays every node out in world space with no pager at levels A/B/C', () => {
    const host = sizedHost()
    const controller = mountKnowledgeAtlas(
      host,
      {
        key: 'C:all',
        level: 'C',
        title: 't',
        subject: 'math',
        domain: 'fractions',
        nodes: Array.from({ length: 10 }, (_, i) => ({ id: `topic:${i + 1}`, label: `点 ${i + 1}`, status: 'available' })),
      },
      { activate: vi.fn(), challenge: vi.fn() },
    )
    expect(host.querySelectorAll('[data-action="node"]')).toHaveLength(10)
    expect(host.querySelector('.nka-pages')).toBeNull()
    expect(host.querySelector('.nka-camera')).not.toBeNull()
    controller.destroy()
    host.remove()

    const subjectHost = sizedHost()
    const subjectController = mountKnowledgeAtlas(
      subjectHost,
      {
        key: 'A:all',
        level: 'A',
        title: 't',
        nodes: Array.from({ length: 8 }, (_, i) => ({ id: `subject:s${i}`, label: `科 ${i + 1}`, status: 'available' })),
      },
      { activate: vi.fn(), challenge: vi.fn() },
    )
    expect(subjectHost.querySelectorAll('[data-action="node"]')).toHaveLength(8)
    expect(subjectHost.querySelector('.nka-pages')).toBeNull()
    subjectController.destroy()
    subjectHost.remove()
  })

  it('renders topic dependency edges at level C and none at level B', () => {
    const host = sizedHost()
    const controller = mountKnowledgeAtlas(
      host,
      {
        key: 'C:e',
        level: 'C',
        title: 't',
        nodes: [{ id: 'topic:1', label: '甲' }, { id: 'topic:2', label: '乙' }],
        edges: [{ source: 'topic:1', target: 'topic:2' }],
      },
      { activate: vi.fn(), challenge: vi.fn() },
    )
    expect(host.querySelector('.nka-edges path')).not.toBeNull()
    controller.destroy()
    host.remove()

    const b = sizedHost()
    const cb = mountKnowledgeAtlas(
      b,
      {
        key: 'B:e',
        level: 'B',
        title: 't',
        nodes: [{ id: 'domain:fractions', label: '分数' }, { id: 'domain:decimal', label: '小数' }],
        edges: [{ source: 'domain:fractions', target: 'domain:decimal' }],
      },
      { activate: vi.fn(), challenge: vi.fn() },
    )
    expect(b.querySelector('.nka-edges')).toBeNull()
    cb.destroy()
    b.remove()
  })

  it('keeps the three-per-page stage pager at level D', () => {
    const host = sizedHost()
    const controller = mountKnowledgeAtlas(
      host,
      {
        key: 'D:1',
        level: 'D',
        title: '分数',
        subject: 'math',
        topic: 'fraction',
        nodes: [1, 2, 3, 4, 5].map((i) => ({ id: `stage:t:${i}`, label: `难度 ${i}`, status: 'available' })),
        selectedId: 'stage:t:1',
        canChallenge: true,
      },
      { activate: vi.fn(), challenge: vi.fn() },
    )
    expect(host.querySelectorAll('[data-action="node"]')).toHaveLength(3)
    expect(host.querySelector('.nka-pages')).not.toBeNull()
    controller.destroy()
    host.remove()
  })

  it('keeps the level-D stage scene at the identity camera (not translated by the pager)', () => {
    const host = sizedHost()
    const controller = mountKnowledgeAtlas(
      host,
      {
        key: 'D:1',
        level: 'D',
        title: '分数',
        subject: 'math',
        topic: 'fraction',
        nodes: [1, 2, 3, 4, 5].map((i) => ({ id: `stage:t:${i}`, label: `难度 ${i}`, status: 'available' })),
        selectedId: 'stage:t:1',
        canChallenge: true,
      },
      { activate: vi.fn(), challenge: vi.fn() },
    )
    const camera = host.querySelector<HTMLElement>('.nka-camera')
    expect(camera).not.toBeNull()
    // The fixed 600x490 scene must not be shifted down over the pager/CTA band.
    expect(camera!.style.transform).toMatch(/^translate\(0px, 0px\) scale\(1\)$/)
    const world = host.querySelector<HTMLElement>('.nka-world')
    expect(world).not.toBeNull()
    expect(parseFloat(world!.style.top)).toBeLessThan(150)
    controller.destroy()
    host.remove()
  })

  it('removes camera listeners on destroy so later wheel/pointer gestures are inert', () => {
    const host = sizedHost()
    const onZoom = vi.fn()
    const controller = mountKnowledgeAtlas(
      host,
      { key: 'C:d', level: 'C', title: 't', nodes: [{ id: 'topic:1', label: '甲' }] },
      { activate: vi.fn(), challenge: vi.fn(), onZoom },
    )
    host.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -120 }))
    expect(onZoom).toHaveBeenCalledTimes(1)
    controller.destroy()
    host.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -120 }))
    host.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, pointerType: 'mouse', isPrimary: true }))
    host.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: 12, clientY: 12 }))
    host.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: 12, clientY: 12 }))
    expect(onZoom).toHaveBeenCalledTimes(1)
    expect(host.querySelector('.nka-camera')).toBeNull()
    host.remove()
  })

  it('resets the camera to identity when update() moves to a new level key', () => {
    const host = sizedHost()
    const controller = mountKnowledgeAtlas(
      host,
      { key: 'C:camera-reset', level: 'C', title: 't', nodes: [{ id: 'topic:1', label: '甲' }, { id: 'topic:2', label: '乙' }] },
      { activate: vi.fn(), challenge: vi.fn() },
    )
    controller.zoomBy(1.5)
    expect(host.querySelector<HTMLElement>('.nka-camera')!.style.transform).toMatch(/scale\(1\.5\)/)
    controller.update({
      key: 'B:camera-reset',
      level: 'B',
      title: 't',
      nodes: [{ id: 'domain:fractions', label: '分数', status: 'available' }],
    })
    // The previous level's zoom must not leak into the new level: the camera is
    // reset to identity before drawing, then clamped/centred for the new world.
    const after = host.querySelector<HTMLElement>('.nka-camera')!.style.transform
    expect(after).toMatch(/scale\(1\)$/)
    expect(after).not.toContain('scale(1.5)')
    controller.destroy()
    host.remove()
  })

  it('provides an English translation for learning.topicNotFound', () => {
    expect(enUS.learning.topicNotFound).toBe('Topic not found')
  })

  it('declares the level-entry animation and disables it under reduced motion', () => {
    // A level change rebuilds .nka-camera, so the fresh element carries an entry
    // fade — a persistent transform transition would instead lag pan/zoom
    // gestures and would animate zoomBy()/resetCamera(). The keyframe must not
    // own `transform`: that would drop the camera's inline translate (with the
    // 41px progress-pill inset) for 280ms and snap it back on animation end.
    expect(atlasCssSource).toMatch(/@keyframes nka-level-in\{from\{opacity:\.6\}to\{opacity:1\}\}/)
    expect(atlasCssSource).toMatch(/\.nka-camera\.nka-level-in\{animation:nka-level-in 280ms ease-out\}/)
    // Regression guard: neither the persistent transition nor its gesture
    // suspension toggle may come back, both would lag a live gesture.
    expect(atlasCssSource).not.toMatch(/\.nka-camera\{[^}]*transition:transform/)
    expect(atlasCssSource).not.toContain('nka-camera-live')
    // Users who opt out of motion get an instant cut, matching the runtime's own
    // `prefers-reduced-motion` guard which disables animation but not interaction.
    expect(atlasCssSource).toMatch(
      /@media\(prefers-reduced-motion:reduce\)\{[\s\S]*?\.nka-root \.nka-camera\.nka-level-in\{animation:none/,
    )
  })

  it('marks the rebuilt camera for a level-entry animation only on a level change', () => {
    const host = sizedHost()
    const controller = mountKnowledgeAtlas(
      host,
      { key: 'C:entry', level: 'C', title: 't', nodes: [{ id: 'topic:1', label: '甲', status: 'available' }, { id: 'topic:2', label: '乙', status: 'available' }] },
      { activate: vi.fn(), challenge: vi.fn() },
    )
    const initial = host.querySelector<HTMLElement>('.nka-camera')!
    expect(initial.classList.contains('nka-level-in')).toBe(false)
    controller.update({
      key: 'B:entry',
      level: 'B',
      title: 't',
      nodes: [{ id: 'domain:fractions', label: '分数', status: 'available' }],
    })
    const descended = host.querySelector<HTMLElement>('.nka-camera')!
    expect(descended).not.toBe(initial)
    expect(descended.classList.contains('nka-level-in')).toBe(true)
    // A status-only update keeps the same camera element, so the entry animation
    // is not re-triggered on every progress refresh.
    controller.update({
      key: 'B:entry',
      level: 'B',
      title: 't',
      nodes: [{ id: 'domain:fractions', label: '分数', status: 'complete' }],
    })
    expect(host.querySelector('.nka-camera')).toBe(descended)
    controller.destroy()
    host.remove()
  })

  it('emits activate, onInteract and onZoom(1) on a domain node tap', () => {
    const host = sizedHost()
    const activate = vi.fn()
    const onInteract = vi.fn()
    const onZoom = vi.fn()
    const controller = mountKnowledgeAtlas(
      host,
      { key: 'B:math', level: 'B', title: '数学', nodes: [{ id: 'domain:fractions', label: '分数', status: 'available' }] },
      { activate, challenge: vi.fn(), onInteract, onZoom },
    )
    host.querySelector<HTMLElement>('[data-action="node"]')!.click()
    expect(activate).toHaveBeenCalledWith('domain:fractions')
    expect(onInteract).toHaveBeenCalledTimes(1)
    expect(onZoom).toHaveBeenCalledWith(1)
    controller.destroy()
    host.remove()
  })

  it('emits onZoom(2) and onInteract on a topic node tap', () => {
    const host = sizedHost()
    const onInteract = vi.fn()
    const onZoom = vi.fn()
    const controller = mountKnowledgeAtlas(
      host,
      { key: 'C:fraction', level: 'C', title: '分数', nodes: [{ id: 'topic:fraction', label: '分数', status: 'available' }] },
      { activate: vi.fn(), challenge: vi.fn(), onInteract, onZoom },
    )
    host.querySelector<HTMLElement>('[data-action="node"]')!.click()
    expect(onZoom).toHaveBeenCalledWith(2)
    expect(onInteract).toHaveBeenCalledTimes(1)
    controller.destroy()
    host.remove()
  })

  it('emits onZoom(2) when update() descends into level D', () => {
    const host = sizedHost()
    const onZoom = vi.fn()
    const controller = mountKnowledgeAtlas(
      host,
      { key: 'C:fraction-d', level: 'C', title: '分数', nodes: [{ id: 'topic:fraction', label: '分数', status: 'available' }] },
      { activate: vi.fn(), challenge: vi.fn(), onZoom },
    )
    onZoom.mockClear()
    controller.update({
      key: 'D:fraction-d',
      level: 'D',
      title: '分数',
      nodes: [{ id: 'stage:1', label: '基础', status: 'available' }],
      canChallenge: true,
    })
    expect(onZoom).toHaveBeenCalledWith(2)
    controller.destroy()
    host.remove()
  })

  it('keeps the first A/B/C row clear of the fixed progress bar, even at MIN_SCALE', () => {
    const host = sizedHost()
    const controller = mountKnowledgeAtlas(
      host,
      {
        key: 'C:progress-inset',
        level: 'C',
        title: 't',
        subject: 'math',
        domain: 'fractions',
        nodes: [{ id: 'topic:1', label: '甲', status: 'available' }],
        progress: { done: 0, total: 3, label: 'progress' },
      },
      { activate: vi.fn(), challenge: vi.fn() },
    )
    const firstTop = () => {
      const node = host.querySelector<HTMLElement>('[data-action="node"]')!
      const camera = host.querySelector<HTMLElement>('.nka-camera')!
      const cameraY = parseFloat(/translate\([^,]+,\s*(-?[\d.]+)px\)/.exec(camera.style.transform)![1])
      const scale = parseFloat(/scale\(([\d.]+)\)/.exec(camera.style.transform)![1])
      // --y is the world-space slot offset, so it scales with the camera.
      return parseFloat(node.style.getPropertyValue('--y')) * scale + cameraY
    }
    // The screen-fixed .nka-progress pill is 7px inset + 34px tall.
    expect(firstTop()).toBeGreaterThanOrEqual(41)
    // A short world cannot be panned at all at MIN_SCALE, so the inset must hold
    // in the camera's own clamp rather than relying on a pannable overflow.
    controller.zoomBy(0.01)
    expect(host.querySelector<HTMLElement>('.nka-camera')!.style.transform).toMatch(/scale\(0\.6\)/)
    expect(firstTop()).toBeGreaterThanOrEqual(41)
    controller.destroy()
    host.remove()
  })

  it('keeps the first row clear of the progress bar when the world is taller than the host', () => {
    // A phone-width host with a crowded level: the world overflows, so the camera
    // is pannable and rests at the top — the common case the consolidation exists
    // for. `inset` must be the resting position, not just the pan ceiling.
    const cases: Array<{ level: 'A' | 'B' | 'C'; nodes: AtlasSnapshot['nodes']; worldH: number }> = [
      {
        level: 'B',
        nodes: Array.from({ length: 8 }, (_, i) => ({ id: `domain:d${i + 1}`, label: `领域 ${i + 1}`, status: 'available' as const })),
        worldH: 555.1,
      },
      {
        level: 'C',
        nodes: Array.from({ length: 10 }, (_, i) => ({ id: `topic:${i + 1}`, label: `点 ${i + 1}`, status: 'available' as const })),
        worldH: 695.1,
      },
    ]
    for (const { level, nodes, worldH } of cases) {
      const host = document.createElement('div')
      Object.defineProperty(host, 'clientWidth', { value: 360 })
      Object.defineProperty(host, 'clientHeight', { value: 500 })
      document.body.append(host)
      const controller = mountKnowledgeAtlas(
        host,
        {
          key: `${level}:tall`,
          level,
          title: 't',
          subject: 'math',
          domain: 'fractions',
          nodes,
          progress: { done: 0, total: nodes.length, label: 'progress' },
        },
        { activate: vi.fn(), challenge: vi.fn() },
      )
      // Sanity-check the fixture really does overflow the host.
      expect(atlasLayout(level, 360, 500, nodes.length, 0, true).world!.h).toBeCloseTo(worldH, 1)
      const camera = host.querySelector<HTMLElement>('.nka-camera')!
      const cameraY = parseFloat(/translate\([^,]+,\s*(-?[\d.]+)px\)/.exec(camera.style.transform)![1])
      const scale = parseFloat(/scale\(([\d.]+)\)/.exec(camera.style.transform)![1])
      // Pick the top-most rendered node: the world's first row, not DOM order.
      const tops = Array.from(host.querySelectorAll<HTMLElement>('[data-action="node"]')).map(
        (node) => parseFloat(node.style.getPropertyValue('--y')) * scale + cameraY,
      )
      expect(Math.min(...tops)).toBeGreaterThanOrEqual(41)
      controller.destroy()
      host.remove()
    }
  })

  it('fires the level-entry cancel on the first gesture, not the animation', () => {
    const host = sizedHost()
    const controller = mountKnowledgeAtlas(
      host,
      { key: 'C:entry-cancel', level: 'C', title: 't', nodes: [{ id: 'topic:1', label: '甲', status: 'available' }, { id: 'topic:2', label: '乙', status: 'available' }] },
      { activate: vi.fn(), challenge: vi.fn() },
    )
    controller.update({
      key: 'B:entry-cancel',
      level: 'B',
      title: 't',
      nodes: [{ id: 'domain:fractions', label: '分数', status: 'available' }, { id: 'domain:decimal', label: '小数', status: 'available' }],
    })
    const descended = host.querySelector<HTMLElement>('.nka-camera')!
    expect(descended.classList.contains('nka-level-in')).toBe(true)
    // A gesture inside the entry fade must cancel the class so the level is
    // immediately interactive.
    host.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -120 }))
    expect(descended.classList.contains('nka-level-in')).toBe(false)
    expect(descended.style.transform).toMatch(/scale\(/)
    controller.destroy()
    host.remove()
  })

  it('ascends at most once per pinch gesture, even when touchstart repeats', () => {
    const touch = (identifier: number, x: number, y: number) =>
      ({ identifier, clientX: x, clientY: y }) as unknown as Touch
    const fire = (target: HTMLElement, type: string, touches: Touch[]) => {
      const e = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(e, 'touches', { value: touches })
      target.dispatchEvent(e as TouchEvent)
    }
    const host = sizedHost()
    const ascend = vi.fn()
    const controller = mountKnowledgeAtlas(
      host,
      {
        key: 'B:pinch-once',
        level: 'B',
        title: '数学',
        nodes: [
          { id: 'domain:fractions', label: '分数', status: 'available' },
          { id: 'domain:decimal', label: '小数', status: 'available' },
        ],
      },
      { activate: vi.fn(), challenge: vi.fn(), ascend },
    )
    fire(host, 'touchstart', [touch(0, 100, 100), touch(1, 140, 100)])
    fire(host, 'touchmove', [touch(0, 100, 100), touch(1, 220, 100)])
    expect(ascend).toHaveBeenCalledTimes(1)
    // Android re-announces the fingers mid-gesture without any touchend; that is
    // still one gesture and must not ascend a second time (D→C→B in one pinch).
    fire(host, 'touchstart', [touch(0, 100, 100), touch(1, 140, 100)])
    fire(host, 'touchmove', [touch(0, 100, 100), touch(1, 220, 100)])
    expect(ascend).toHaveBeenCalledTimes(1)
    controller.destroy()
    host.remove()
  })

  it('allows a fresh pinch-out gesture to ascend again', () => {
    const touch = (identifier: number, x: number, y: number) =>
      ({ identifier, clientX: x, clientY: y }) as unknown as Touch
    const fire = (target: HTMLElement, type: string, touches: Touch[]) => {
      const e = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(e, 'touches', { value: touches })
      target.dispatchEvent(e as TouchEvent)
    }
    const host = sizedHost()
    const ascend = vi.fn()
    const controller = mountKnowledgeAtlas(
      host,
      {
        key: 'B:pinch-again',
        level: 'B',
        title: '数学',
        nodes: [
          { id: 'domain:fractions', label: '分数', status: 'available' },
          { id: 'domain:decimal', label: '小数', status: 'available' },
        ],
      },
      { activate: vi.fn(), challenge: vi.fn(), ascend },
    )
    fire(host, 'touchstart', [touch(0, 100, 100), touch(1, 140, 100)])
    fire(host, 'touchmove', [touch(0, 100, 100), touch(1, 220, 100)])
    expect(ascend).toHaveBeenCalledTimes(1)
    // Every finger lifted: the next pinch is a new gesture.
    fire(host, 'touchend', [])
    fire(host, 'touchstart', [touch(0, 100, 100), touch(1, 140, 100)])
    fire(host, 'touchmove', [touch(0, 100, 100), touch(1, 220, 100)])
    expect(ascend).toHaveBeenCalledTimes(2)
    controller.destroy()
    host.remove()
  })

  it('ascends on pinch-out below level A and stays put at level A', () => {
    const touch = (identifier: number, x: number, y: number) =>
      ({ identifier, clientX: x, clientY: y }) as unknown as Touch
    const fire = (target: HTMLElement, type: string, touches: Touch[]) => {
      const e = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(e, 'touches', { value: touches })
      target.dispatchEvent(e as TouchEvent)
    }
    const host = sizedHost()
    const ascend = vi.fn()
    const controller = mountKnowledgeAtlas(
      host,
      {
        key: 'B:pinch',
        level: 'B',
        title: '数学',
        nodes: [
          { id: 'domain:fractions', label: '分数', status: 'available' },
          { id: 'domain:decimal', label: '小数', status: 'available' },
        ],
      },
      { activate: vi.fn(), challenge: vi.fn(), ascend },
    )
    fire(host, 'touchstart', [touch(0, 100, 100), touch(1, 140, 100)])
    fire(host, 'touchmove', [touch(0, 100, 100), touch(1, 180, 100)])
    expect(ascend).toHaveBeenCalledTimes(1)
    // A further spread past the threshold within the same gesture must not re-fire.
    fire(host, 'touchmove', [touch(0, 100, 100), touch(1, 260, 100)])
    expect(ascend).toHaveBeenCalledTimes(1)
    controller.destroy()
    // After destroy the touch listeners are gone, so a fresh gesture is inert.
    fire(host, 'touchstart', [touch(0, 100, 100), touch(1, 140, 100)])
    fire(host, 'touchmove', [touch(0, 100, 100), touch(1, 180, 100)])
    expect(ascend).toHaveBeenCalledTimes(1)
    host.remove()

    const hostA = sizedHost()
    const ascendA = vi.fn()
    const controllerA = mountKnowledgeAtlas(
      hostA,
      { key: 'A:pinch', level: 'A', title: '宇宙', nodes: [{ id: 'subject:math', label: '数学', status: 'available' }] },
      { activate: vi.fn(), challenge: vi.fn(), ascend: ascendA },
    )
    fire(hostA, 'touchstart', [touch(0, 100, 100), touch(1, 140, 100)])
    fire(hostA, 'touchmove', [touch(0, 100, 100), touch(1, 180, 100)])
    expect(ascendA).not.toHaveBeenCalled()
    controllerA.destroy()
    hostA.remove()
  })
})
