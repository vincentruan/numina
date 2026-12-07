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
  const result = await page.evaluate(() => {
    const metrics = (window as unknown as {
      __universeMetrics?: { frameTimes: number[]; backend: string; drawCalls: number; triangles: number }
    }).__universeMetrics
    if (!metrics || metrics.frameTimes.length < 60) return null
    const sorted = [...metrics.frameTimes].sort((a, b) => a - b)
    const avg = metrics.frameTimes.reduce((sum, value) => sum + value, 0) / metrics.frameTimes.length
    return {
      avg,
      p95: sorted[Math.floor(sorted.length * 0.95)],
      fps: 1000 / avg,
      frames: metrics.frameTimes.length,
      drawCalls: metrics.drawCalls,
      triangles: metrics.triangles,
    }
  })
  const backend = await page.locator('[data-test="universe-scene"]').getAttribute('data-renderer')
  console.log('MOBILE FPS', JSON.stringify({ viewport: '390x844', backend, ...result }))
  expect(result).not.toBeNull()
  expect(result!.fps).toBeGreaterThanOrEqual(30)
})
