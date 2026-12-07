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
    expect(overlay).toContain('min-width: 44px')
    expect(overlay).toContain('min-height: 44px')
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

  it('pauses on deactivation and resumes when activated', () => {
    expect(component).toContain('onDeactivated(')
    expect(component).toContain('onActivated(')
  })
})
