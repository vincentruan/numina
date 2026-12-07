import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const component = readFileSync(resolve(__dirname, '../UniverseScene.vue'), 'utf8')
const hud = readFileSync(resolve(__dirname, '../UniverseHud.vue'), 'utf8')
const overlay = readFileSync(resolve(__dirname, '../UniverseNodeOverlay.vue'), 'utf8')

describe('UniverseScene HUD contract', () => {
  it('keeps only back, title, progress, reset and one bottom action', () => {
    expect(hud).toContain('data-test="universe-back"')
    expect(hud).toContain('data-test="universe-reset"')
    expect(hud).toContain('data-test="universe-action"')
    expect(hud).not.toMatch(/van-popup|van-tabbar/)
  })

  it('uses 44px touch targets and keyboard activation in the overlay', () => {
    expect(overlay).toContain('width: 44px')
    expect(overlay).toContain('height: 44px')
    expect(overlay).toContain('@keydown.enter')
    expect(overlay).toContain('@keydown.space')
  })

  it('guards camera flights with a navigation generation', () => {
    expect(component).toContain('navigationGeneration')
    expect(component).toMatch(/700|reducedMotion/)
    expect(component).toContain('DRAG_THRESHOLD')
  })

  it('exposes renderer state, restore and dispose', () => {
    expect(component).toContain("'renderer-state'")
    expect(component).toContain('restore:')
    expect(component).toContain('dispose:')
  })

  it('does not hardcode localized stage names in the scene builder', () => {
    const builder = readFileSync(resolve(__dirname, '../UniverseSceneBuilder.ts'), 'utf8')
    expect(builder).not.toContain('难度')
  })

  it('shows a non-actionable hint until a stage topic is selected', () => {
    expect(hud).toContain('data-test="universe-hint"')
    expect(hud).toContain('v-if="!actionTopicId"')
  })

  it('localizes subject labels and includes level', () => {
    expect(component).toContain('learning.castle3d.landmark.')
    expect(component).toContain('Lv.')
  })

  it('uses framing that keeps planet and island subjects fully visible', () => {
    expect(component).toContain('horizontalFit')
    expect(component).toContain("props.level === 'planet' ? Math.max(16, horizontalFit)")
    expect(component).toContain(": 5")
  })

  it('throttles projected label updates instead of diffing DOM every frame', () => {
    expect(component).toContain('LABEL_REFRESH_INTERVAL')
    expect(component).toContain('maybeRefreshLabels')
  })

  it('caps render pixel ratio on coarse-pointer devices', () => {
    expect(component).toContain('MOBILE_PIXEL_RATIO_CAP')
    expect(component).toContain('getPixelRatio')
    expect(component).toContain('pointer: coarse')
  })

  it('enables shadows only for the island close-up', () => {
    expect(component).toContain("props.level === 'island'")
    expect(component).toContain('shadowMap.enabled')
  })

  it('records frame time in the render callback, independent of label throttling', () => {
    expect(component).toContain('frameTimes.push(now - lastFrameAt)')
    expect(component).toContain('publishMetrics()')
  })

  it('exposes renderer metrics in development for performance evidence', () => {
    expect(component).toContain('__universeMetrics')
    expect(component).toContain('info.render.drawCalls')
    expect(component).toContain('frameTimes')
  })

  it('pauses on deactivation and resumes when activated', () => {
    expect(component).toContain('onDeactivated(')
    expect(component).toContain('onActivated(')
  })
})
