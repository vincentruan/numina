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
  const result = await page.evaluate(() => new Promise<{ avg: number; p95: number; fps: number; frames: number }>((resolve) => {
    const times: number[] = []
    let last = performance.now()
    function tick(now: number) {
      times.push(now - last); last = now
      if (times.length < 180) requestAnimationFrame(tick)
      else {
        const sorted = [...times].sort((a, b) => a - b)
        const avg = times.reduce((a, b) => a + b, 0) / times.length
        resolve({ avg, p95: sorted[Math.floor(sorted.length * 0.95)], fps: 1000 / avg, frames: times.length })
      }
    }
    requestAnimationFrame(tick)
  }))
  const backend = await page.locator('[data-test="universe-scene"]').getAttribute('data-renderer')
  console.log('MOBILE FPS', JSON.stringify({ viewport: '390x844', backend, ...result }))
  expect(result.fps).toBeGreaterThanOrEqual(30)
})
