import { test, expect, devices, type Page } from '@playwright/test'
import { childFamily } from '../lib/fixtures'

type ProbeResult = {
  avg: number
  p95: number
  fps: number
  frames: number
  source: 'stable' | 'cumulative'
  cumulativeFrames: number
  drawCalls: number
  triangles: number
  backend: string
}

async function probe(page: Page): Promise<ProbeResult | null> {
  return page.evaluate(async () => {
    const readMetrics = () => (window as unknown as {
      __universeMetrics?: { stableFrameTimes: number[]; frameTimes: number[]; backend: string; drawCalls: number; triangles: number }
    }).__universeMetrics
    const deadline = performance.now() + 30_000
    while (performance.now() < deadline) {
      const metrics = readMetrics()
      if (metrics) {
        const stable = metrics.stableFrameTimes.length >= 40
          ? metrics.stableFrameTimes
          : metrics.frameTimes.filter((value) => value > 0 && value < 250).slice(-40)
        const source: 'stable' | 'cumulative' = metrics.stableFrameTimes.length >= 40 ? 'stable' : 'cumulative'
        if (stable.length >= 20) {
          const sorted = [...stable].sort((a, b) => a - b)
          const avg = stable.reduce((sum, value) => sum + value, 0) / stable.length
          return {
            avg,
            p95: sorted[Math.floor(sorted.length * 0.95)],
            fps: 1000 / avg,
            frames: stable.length,
            source,
            cumulativeFrames: metrics.frameTimes.length,
            drawCalls: metrics.drawCalls,
            triangles: metrics.triangles,
            backend: metrics.backend,
          }
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    return null
  })
}

async function rendererInfo(page: Page): Promise<string> {
  return page.evaluate(() => {
    const canvas = document.querySelector('[data-test="universe-scene"] canvas') as HTMLCanvasElement | null
    const gl = canvas?.getContext('webgl2')
    const debug = gl?.getExtension('WEBGL_debug_renderer_info')
    if (!gl || !debug) return ''
    return String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL))
  })
}

function assertPerformance(result: ProbeResult, renderer: string): void {
  expect(result.drawCalls).toBeLessThanOrEqual(300)
  expect(result.triangles).toBeLessThanOrEqual(2_000_000)
  if (/SwiftShader|llvmpipe|Software/i.test(renderer)) {
    console.log('SOFTWARE RENDERER FPS NOT A HARDWARE GATE', JSON.stringify({ renderer, fps: result.fps }))
    return
  }
  expect(result.fps).toBeGreaterThanOrEqual(30)
}

test.use({ ...devices['Pixel 5'] })

test('Pixel 5 emulated mobile frame probe', async ({ page }) => {
  test.setTimeout(90_000)
  await childFamily(page)
  await page.goto('/child/learning/castle-3d')
  await expect(page.locator('[data-test="universe-scene"]')).toBeVisible({ timeout: 15_000 })
  await page.waitForTimeout(4_000)
  const result = await probe(page)
  const renderer = await rendererInfo(page)
  console.log('PIXEL5 FPS', JSON.stringify({ renderer, ...result }))
  expect(result).not.toBeNull()
  assertPerformance(result!, renderer)
})
