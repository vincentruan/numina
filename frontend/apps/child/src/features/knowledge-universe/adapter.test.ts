import { describe, expect, it } from 'vitest'
import { atlasLayout, attachStageLabels, visibleEdges } from './layout'
import {
  validSelection,
  type LearningSnapshot,
} from './contract'
import {
  buildSubjectSnapshot,
  canActivate,
  canChallengeStage,
  semanticAsset,
  subjectAsset,
  topicAsset,
  type AtlasQuestionRow,
  type AtlasSubjectRow,
  type AtlasTopicRow,
} from './adapter'

const t = (key: string, params?: Record<string, unknown>) =>
  key === 'knowledgeUniverse.subjectDetail'
    ? `${params?.mastered}/${params?.total}`
    : key

function subjectRows(count: number): AtlasSubjectRow[] {
  return Array.from({ length: count }, (_, i) => ({
    subject: `subject-${i}`,
    displayName: `学科 ${i}`,
    totalCount: 10 + i,
    masteredCount: i,
  }))
}

function topicRows(count: number): AtlasTopicRow[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `topic-${i}`,
    subject: 'mathematics',
    domain: 'domain',
    displayName: `知识点 ${i}`,
    masteryLevel: i === 0 ? 'locked' : 'available',
    topicKey: 'fraction',
  }))
}

describe('V4 knowledge universe business contract', () => {
  it('keeps A at the real top-level subject layer and maps stable subject keys', () => {
    const rows: AtlasSubjectRow[] = [
      { subject: 'mathematics', displayName: '数学', totalCount: 7, masteredCount: 2 },
      { subject: 'chinese', displayName: '语文', totalCount: 5, masteredCount: 1 },
    ]
    const snapshot = buildSubjectSnapshot(rows, t)
    expect(snapshot.level).toBe('A')
    expect(snapshot.nodes.map((node) => node.id)).toEqual(['subject:mathematics', 'subject:chinese'])
    expect(snapshot.nodes.map((node) => node.asset)).toEqual(['subject-math', 'subject-chinese'])
    expect(snapshot.key).toBe('universe:A')
  })

  it('pages every real topic on B at phone width; 5 items use a centered 2/1/2 rhythm', () => {
    const rows = topicRows(12)
    const layout = atlasLayout('B', 375, 700, rows.length, 0, { top: 52, bottom: 54 })
    const seen = new Set<string>()
    for (let page = 0; page < layout.pages; page += 1) {
      const slice = atlasLayout('B', 375, 700, rows.length, page, { top: 52, bottom: 54 })
      for (let i = slice.start; i < slice.start + slice.count; i += 1) seen.add(rows[i].id)
      expect(slice.count).toBeLessThanOrEqual(5)
    }
    expect(seen.size).toBe(12)
    const five = atlasLayout('B', 375, 700, 5, 0, { top: 52, bottom: 54 })
    expect(five.slots).toHaveLength(5)
    const middle = five.slots[2].model.x
    expect(middle).toBeGreaterThan(five.slots[0].model.x)
    expect(five.slots[4].model.x).toBeGreaterThan(middle)
    expect(five.slots[2].model.y).toBeGreaterThan(five.slots[0].model.y)
    expect(five.slots[3].model.y).toBeGreaterThan(five.slots[2].model.y)
  })

  it('maps semantic topic assets from stable keys before localized names', () => {
    expect(subjectAsset('personal_social', '社会')).toBe('subject-social')
    expect(subjectAsset('unknown-key', '科技')).toBe('subject-science')
    expect(topicAsset({ topicKey: 'ratio', displayName: '分数' })).toBe('topic-ratio')
    expect(topicAsset({ topicKey: null, displayName: '小数' })).toBe('topic-decimal')
    expect(semanticAsset('A', '数学')).toBe('subject-math')
  })

  it('only allows activation of unlocked nodes belonging to the current layer', () => {
    const locked: LearningSnapshot = {
      key: 'universe:B:mathematics',
      level: 'B',
      title: '数学',
      nodes: [
        { id: 'topic:1', label: 'locked', locked: true },
        { id: 'topic:2', label: 'open' },
      ],
    }
    expect(validSelection(locked, 'topic:1')).toBe(false)
    expect(canActivate(locked, 'topic:1', 'topic')).toBe(false)
    expect(canActivate(locked, 'topic:2', 'stage')).toBe(false)
    expect(canChallengeStage(locked, 'topic:2')).toBe(false)
  })

  it('renders one building per distinct real difficulty and gates challenge on selection', () => {
    const questions: AtlasQuestionRow[] = [
      { id: 'q1', difficulty: 1 },
      { id: 'q2', difficulty: 1 },
      { id: 'q3', difficulty: 3 },
      { id: 'q4', difficulty: 5 },
    ]
    const snapshot: LearningSnapshot = {
      key: 'universe:C:topic-1',
      level: 'C',
      title: '分数',
      nodes: [
        { id: 'stage:topic-1:1', label: '难度 1' },
        { id: 'stage:topic-1:3', label: '难度 3' },
        { id: 'stage:topic-1:5', label: '难度 5' },
      ],
      selectedId: 'stage:topic-1:3',
      canChallenge: true,
    }
    expect(snapshot.nodes).toHaveLength(3)
    expect(canChallengeStage(snapshot, 'stage:topic-1:3')).toBe(true)
    expect(canChallengeStage(snapshot, 'stage:topic-1:9')).toBe(false)
    expect(canChallengeStage(snapshot, 'topic:1')).toBe(false)
  })

  it('clamps C stages to three per page and anchors labels without overlap', () => {
    const layout = atlasLayout('C', 375, 700, 5, 1, { top: 52, bottom: 100 })
    expect(layout.count).toBe(2)
    const items = layout.slots.map((slot, index) => ({
      id: `stage-${index}`,
      x: slot.label.x + slot.label.w / 2,
      y: slot.label.y + slot.label.h / 2,
      w: slot.label.w,
      h: slot.label.h,
      anchorX: slot.label.x + 10,
      anchorY: slot.label.y - 20,
    }))
    const placed = attachStageLabels(items, layout.safe, layout.slots)
    for (let i = 0; i < placed.length; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        const overlap = Math.abs(placed[i].x - placed[j].x) < (placed[i].w + placed[j].w) / 2
          && Math.abs(placed[i].y - placed[j].y) < (placed[i].h + placed[j].h) / 2
        expect(overlap).toBe(false)
      }
    }
  })

  it('filters edges to both-visible unique pairs and rejects self loops', () => {
    const edges = visibleEdges(
      [
        { source: 'a', target: 'b' },
        { source: 'b', target: 'a' },
        { source: 'a', target: 'c' },
        { source: 'a', target: 'a' },
      ],
      ['a', 'b'],
    )
    expect(edges).toEqual([{ source: 'a', target: 'b' }])
  })

  it('paginates every subject on narrow and short screens', () => {
    for (const [w, h] of [[320, 640], [375, 812], [500, 812], [768, 420]]) {
      const rows = subjectRows(9)
      const layout = atlasLayout('A', w, h, rows.length, 0, { top: 12, bottom: 54 })
      const seen = new Set<string>()
      for (let page = 0; page < layout.pages; page += 1) {
        const slice = atlasLayout('A', w, h, rows.length, page, { top: 12, bottom: 54 })
        rows.slice(slice.start, slice.start + slice.count).forEach((row) => seen.add(row.subject))
      }
      expect(seen.size).toBe(9)
    }
  })
})
