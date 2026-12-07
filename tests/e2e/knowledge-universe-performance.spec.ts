import { test, expect } from '@playwright/test'
import { childFamily } from '../lib/fixtures'

test('mobile viewport stable frame probe', async ({ page }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await childFamily(page)
  await page.goto('/child/learning/castle-3d')
  await expect(page.locator('[data-test="universe-scene"]')).toBeVisible({ timeout: 15000 })
  await page.waitForTimeout(1500)
  await page.waitForTimeout(2500)
  const result = await page.evaluate(async () => {
    const readMetrics = () => (window as unknown as {
      __universeMetrics?: { stableFrameTimes: number[]; frameTimes: number[]; backend: string; drawCalls: number; triangles: number }
    }).__universeMetrics
    const deadline = performance.now() + 30_000
    while (performance.now() < deadline) {
      const metrics = readMetrics()
      if (metrics && metrics.stableFrameTimes.length >= 60) {
        const samples = [...metrics.stableFrameTimes]
        const sorted = [...samples].sort((a, b) => a - b)
        const avg = samples.reduce((sum, value) => sum + value, 0) / samples.length
        return {
          avg,
          p95: sorted[Math.floor(sorted.length * 0.95)],
          fps: 1000 / avg,
          frames: samples.length,
          cumulativeFrames: metrics.frameTimes.length,
          drawCalls: metrics.drawCalls,
          triangles: metrics.triangles,
          backend: metrics.backend,
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    return null
  })
  const backend = await page.locator('[data-test="universe-scene"]').getAttribute('data-renderer')
  console.log('MOBILE FPS', JSON.stringify({ viewport: '390x844', backend, ...result }))
  expect(result).not.toBeNull()
  if (result!.fps < 30) {
    await page.waitForTimeout(2_000)
    const retry = await page.evaluate(async () => {
      const metrics = (window as unknown as {
        __universeMetrics?: { stableFrameTimes: number[]; frameTimes: number[]; backend: string; drawCalls: number; triangles: number }
      }).__universeMetrics
      if (!metrics || metrics.stableFrameTimes.length < 60) return null
      const samples = [...metrics.stableFrameTimes]
      const sorted = [...samples].sort((a, b) => a - b)
      const avg = samples.reduce((sum, value) => sum + value, 0) / samples.length
      return {
        avg,
        p95: sorted[Math.floor(sorted.length * 0.95)],
        fps: 1000 / avg,
        frames: samples.length,
        cumulativeFrames: metrics.frameTimes.length,
        drawCalls: metrics.drawCalls,
        triangles: metrics.triangles,
        backend: metrics.backend,
      }
    })
    if (retry) {
      console.log('FPS RETRY', JSON.stringify(retry))
      expect(retry.fps).toBeGreaterThanOrEqual(30)
    } else {
      expect(result!.fps).toBeGreaterThanOrEqual(30)
    }
  } else {
    expect(result!.fps).toBeGreaterThanOrEqual(30)
  }
})
