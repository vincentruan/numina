import { test, expect, type Page } from '@playwright/test'
import path from 'node:path'
import { childFamily } from '../lib/fixtures'

/**
 * A/B/C visual acceptance for My Knowledge Universe.
 * Uses the real child session and a DEV-only deterministic input fixture so
 * screenshot geometry is reproducible. Renderer backend is recorded from the
 * scene element; fixture screenshots are NOT production-data evidence.
 */

const VIEWPORTS = [
  { name: '390x844', width: 390, height: 844 },
  { name: '430x932', width: 430, height: 932 },
  { name: 'tablet', width: 768, height: 1024 },
] as const

const CAMERA_FLIGHT_SETTLE_MS = 900

async function settleCameraFlight(page: Page): Promise<void> {
  await page.waitForTimeout(CAMERA_FLIGHT_SETTLE_MS)
  await page.evaluate(() => new Promise<void>((resolve) => setTimeout(resolve, 120)))
}

async function prepareFixture(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const towers = ['chinese', 'mathematics', 'english', 'ethics_law', 'art', 'pe_health', 'personal_social', 'information_technology'].map((subject) => ({
      subject,
      mastered_count: 2,
      learning_count: 1,
      review_due_count: 1,
      total_count: 4,
      floors: ['Integer', 'Decimal', 'Fractions', 'Percentage', 'Ratio'].map((domain) => ({
        domain, mastered_count: 1, learning_count: 1, review_due_count: 0, total_count: 3,
      })),
    }))
    const topics = [
      { id: '10000000000000000001', subject: 'mathematics', domain: 'Fractions', name: 'Halves', name_zh: '二分之一', age_group: 'mid' },
      { id: '10000000000000000002', subject: 'mathematics', domain: 'Fractions', name: 'Thirds', name_zh: '三分之一', age_group: 'mid' },
      { id: '10000000000000000003', subject: 'mathematics', domain: 'Fractions', name: 'Compare', name_zh: '比较分数', age_group: 'mid' },
      { id: '10000000000000000004', subject: 'chinese', domain: 'Literature', name: 'Poetry', name_zh: '古诗', age_group: 'mid' },
      { id: '10000000000000000005', subject: 'chinese', domain: 'Literature', name: 'Reading', name_zh: '阅读', age_group: 'mid' },
      { id: '10000000000000000006', subject: 'chinese', domain: 'Writing', name: 'Composition', name_zh: '作文', age_group: 'mid' },
      { id: '10000000000000000007', subject: 'mathematics', domain: 'Measurement', name: 'Length', name_zh: '长度', age_group: 'mid' },
    ]
    ;(window as unknown as { __universeFixture: () => unknown }).__universeFixture = () => ({
      castle: { towers, windows: [], streak_days: 0 },
      topics,
      progress: [
        { topic_id: '10000000000000000001', mastery_level: 'mastered', next_review_at: null },
        { topic_id: '10000000000000000002', mastery_level: 'learning', next_review_at: null },
      ],
      dependencies: [],
      bridges: [
        { from_cluster_domain: 'Fractions', from_subject: 'mathematics', to_cluster_domain: 'Ratio', to_subject: 'mathematics', edge_count: 2, source_type: 'explicit', max_confidence: 1 },
      ],
      clusters: [],
      questions: [
        { topic_id: '10000000000000000001', difficulty: 1 },
        { topic_id: '10000000000000000002', difficulty: 2 },
        { topic_id: '10000000000000000003', difficulty: 3 },
        { topic_id: '10000000000000000004', difficulty: 1 },
        { topic_id: '10000000000000000005', difficulty: 2 },
        { topic_id: '10000000000000000006', difficulty: 1 },
        { topic_id: '10000000000000000007', difficulty: 1 },
      ],
      recommendations: ['10000000000000000002'],
    })
  })
}

for (const viewport of VIEWPORTS) {
  test(`universe A/B/C screenshots at ${viewport.name}`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await page.on('console', (message) => {
      if (message.type() === 'error') console.log('PAGE ERROR:', message.text())
    })
    page.on('pageerror', (error) => console.log('PAGE EXCEPTION:', error.message))
    await childFamily(page)
    await prepareFixture(page)
    await page.goto('/child/learning/castle-3d?preview=universe-fixture')
    await expect(page.locator('[data-test="universe-scene"]')).toBeVisible({ timeout: 15_000 })
    await page.waitForTimeout(1500)
    await settleCameraFlight(page)

    const root = page.locator('[data-test="universe-scene"]')
    const renderer = await root.getAttribute('data-renderer')
    const gpuSupport = await page.evaluate(async () => {
      const gpu = navigator.gpu
      const adapter = gpu ? await gpu.requestAdapter() : null
      return { hasNavigatorGpu: Boolean(gpu), hasAdapter: Boolean(adapter) }
    })
    console.log('GPU SUPPORT', JSON.stringify({ ...gpuSupport, selectedBackend: renderer }))
    const screenshotDir = path.resolve(process.cwd(), '..', 'docs/design/knowledge-universe/verification/screenshots', viewport.name)

    await page.screenshot({ path: `${screenshotDir}/A-universe.png`, fullPage: false })
    const aDrawSources = await page.evaluate(() => (window as unknown as { __universeDrawSources?: unknown }).__universeDrawSources)
    console.log('DRAW SOURCES A', JSON.stringify(aDrawSources))
    await expect(page.locator('[data-test="universe-node"]')).toHaveCount(8)
    await page.locator('[data-test="universe-node"][data-target-id="mathematics"]').click({ timeout: 15_000 })
    await expect(root).toHaveAttribute('data-scene-level', 'planet')
    await expect(page.locator('[data-test="universe-node"]')).toHaveCount(5)
    await settleCameraFlight(page)
    await page.screenshot({ path: `${screenshotDir}/B-planet.png`, fullPage: false })
    const bDrawSources = await page.evaluate(() => (window as unknown as { __universeDrawSources?: unknown }).__universeDrawSources)
    console.log('DRAW SOURCES B', JSON.stringify(bDrawSources))
    await page.locator('[data-test="universe-node"][data-target-id="mathematics:Fractions"]').click({ timeout: 15_000 })
    await expect(root).toHaveAttribute('data-scene-level', 'island')
    await expect(page.locator('[data-test="universe-node"]')).toHaveCount(3)
    await settleCameraFlight(page)
    await page.screenshot({ path: `${screenshotDir}/C-island.png`, fullPage: false })
    const cDrawSources = await page.evaluate(() => (window as unknown as { __universeDrawSources?: unknown }).__universeDrawSources)
    console.log('DRAW SOURCES C', JSON.stringify(cDrawSources))

    const canvas = page.locator('[data-test="universe-scene"] canvas')
    const canvasBox = await canvas.boundingBox()
    const viewportBox = page.viewportSize()!
    expect(canvasBox).not.toBeNull()
    expect((canvasBox!.width * canvasBox!.height) / (viewportBox.width * viewportBox.height)).toBeGreaterThanOrEqual(0.8)
    await expect(page.locator('[data-test="universe-hud"] .universe-hud__action')).toHaveCount(1)
    await expect(page.locator('.van-popup')).toHaveCount(0)
    await expect(page.locator('.van-tabbar')).toHaveCount(1)
    expect(renderer).toBeTruthy()

    const drawSources = await page.evaluate(() => (window as unknown as { __universeDrawSources?: unknown }).__universeDrawSources)
    console.log('DRAW SOURCES', viewport.name, JSON.stringify(drawSources))
    const metrics = await page.evaluate(() => (window as unknown as { __universeMetrics?: {
      backend: string
      frameTimes: number[]
      drawCalls: number
      triangles: number
      memory: { geometries: number; textures: number; total: number }
      mountCount: number
      disposeCount: number
    } }).__universeMetrics)
    expect(metrics).toBeDefined()
    expect(metrics!.drawCalls).toBeGreaterThan(0)
    expect(metrics!.triangles).toBeGreaterThan(0)
    const firstInteractiveMs = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
      return nav ? nav.domContentLoadedEventEnd : 0
    })
    console.log('METRICS', viewport.name, JSON.stringify({
      firstInteractiveMs,
      backend: metrics!.backend,
      frameCount: metrics!.frameTimes.length,
      avgFrameMs: metrics!.frameTimes.length
        ? metrics!.frameTimes.reduce((sum, value) => sum + value, 0) / metrics!.frameTimes.length
        : null,
      p95FrameMs: metrics!.frameTimes.length
        ? [...metrics!.frameTimes].sort((a, b) => a - b)[Math.floor(metrics!.frameTimes.length * 0.95)]
        : null,
      drawCalls: metrics!.drawCalls,
      triangles: metrics!.triangles,
      memory: metrics!.memory,
    }))
  })
}

test('production data universe screenshot (no fixture)', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await childFamily(page)
  await page.goto('/child/learning/castle-3d')
  await expect(page.locator('[data-test="universe-scene"]')).toBeVisible({ timeout: 15_000 })
  await page.waitForTimeout(1200)
  const dir = path.resolve(process.cwd(), '..', 'docs/design/knowledge-universe/verification/screenshots/real-data')
  await page.screenshot({ path: `${dir}/A-universe-real.png`, fullPage: false })
  const nodes = await page.locator('[data-test="universe-node"]').count()
  console.log('REAL DATA', JSON.stringify({ nodes }))
  expect(nodes).toBeGreaterThan(0)
})

test('20 enter/exit cycles keep GPU memory stable', async ({ page }) => {
  test.setTimeout(180_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await childFamily(page)
  await prepareFixture(page)
  await page.goto('/child/learning/castle-3d?preview=universe-fixture')
  await expect(page.locator('[data-test="universe-scene"]')).toBeVisible({ timeout: 15_000 })
  await page.waitForTimeout(500)

  const samples: Array<{ geometries: number; textures: number; total: number; mountCount: number; disposeCount: number }> = []
  for (let i = 0; i < 20; i += 1) {
    await page.goto('/child/')
    await page.goto('/child/learning/castle-3d?preview=universe-fixture')
    await expect(page.locator('[data-test="universe-scene"]')).toBeVisible({ timeout: 15_000 })
    await page.waitForTimeout(120)
    const sample = await page.evaluate(() => (window as unknown as {
      __universeMetrics?: { memory: { geometries: number; textures: number; total: number }; mountCount: number; disposeCount: number }
    }).__universeMetrics)
    if (sample) samples.push({ ...sample.memory, mountCount: sample.mountCount, disposeCount: sample.disposeCount })
  }
  const first = samples[0]
  const last = samples[samples.length - 1]
  expect(first).toBeDefined()
  expect(last).toBeDefined()
  expect(last!.geometries).toBeLessThanOrEqual(first!.geometries + 2)
  expect(last!.textures).toBeLessThanOrEqual(first!.textures + 2)
  console.log('LEAK CHECK', JSON.stringify({ first, last, samples: samples.length }))
})
