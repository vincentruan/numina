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

  it('keeps planet zoom controls clear of the breadcrumb row', () => {
    expect(hud).toContain(':class="`universe-hud--${level}`"')
    expect(hud).toContain('.universe-hud--planet .universe-hud__toolstrip')
    expect(hud).toContain('top: calc(max(8px, env(safe-area-inset-top)) + 96px)')
  })

  it('exposes functional zoom controls that call the camera zoom API', () => {
    expect(hud).toContain('data-test="universe-zoom-in"')
    expect(hud).toContain('data-test="universe-zoom-out"')
    expect(component).toContain('@zoom-in="onZoomIn"')
    expect(component).toContain('@zoom-out="onZoomOut"')
    expect(component).toContain('cameraController?.zoomBy')
  })

  it('renders subject-colored icons inside node labels', () => {
    expect(overlay).toContain('node.accent')
    expect(overlay).toContain('universe-node__glyph--subject')
    expect(component).toContain('accent: subjectAccent(')
  })

  it('uses 44px touch targets and keyboard activation in the overlay', () => {
    expect(overlay).toContain('min-width: 44px')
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
    expect(component).toContain('FRAMING_PROFILES')
    expect(component).toContain('fitRadiusToTargets')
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
    expect(component).toContain('frameTimes.push(duration)')
    expect(component).toContain('render: () => {')
    expect(component).toContain('recordFrameTime(performance.now())')
  })

  it('exposes a stable frame window without discarding cumulative debug samples', () => {
    expect(component).toContain('stableFrameTimes')
    expect(component).toContain('STABLE_FRAME_WINDOW_MS')
    expect(component).toContain('MAX_STABLE_FRAME_MS')
    expect(component).toContain('stableFrameTimes:')
    expect(component).toContain('frameTimes: frameTimes.slice(-120)')
  })

  it('exposes renderer metrics in development for performance evidence', () => {
    expect(component).toContain('__universeMetrics')
    expect(component).toContain('info.render.drawCalls')
    expect(component).toContain('frameTimes')
  })

  it('uses the existing learning.domains translation scope for planet labels', () => {
    expect(component).toContain('learning.domains.${raw}')
    expect(component).not.toContain('learning.castle3d.domains.')
  })

  it('does not truncate projected node labels in the 44px overlay', () => {
    expect(overlay).toContain('.universe-node__label')
    expect(overlay).toContain('max-width: 96px')
  })

  it('pauses on deactivation and resumes when activated', () => {
    expect(component).toContain('onDeactivated(')
    expect(component).toContain('onActivated(')
  })
})

describe('knowledge universe visual framing', () => {
  it('uses a wider field of view on portrait screens', () => {
    expect(component).toContain('portraitFov')
    expect(component).toContain('container.clientWidth / container.clientHeight < 0.75')
  })

  it('places node labels below their landmarks instead of over them', () => {
    expect(component).toContain("bottom.y -= props.level === 'universe' ? 3.1 : 1.1")
  })

  it('uses a layered nebula background', () => {
    expect(component).toContain('radial-gradient')
    expect(component).toContain('#6a5aa8')
  })
})

describe('knowledge universe label treatment', () => {
  it('renders compact pill labels while keeping large touch targets', () => {
    expect(overlay).toContain('flex-direction: row')
    expect(overlay).toContain('border-radius: 18px')
    expect(overlay).toContain('min-width: 44px')
  })
})

describe('knowledge universe final visual pass', () => {
  it('frames subjects and islands much closer on portrait screens', () => {
    expect(component).toContain('FRAMING_PROFILES')
    expect(component).toContain('fitRadiusToTargets')
  })

  it('shows full short labels without truncation', () => {
    expect(overlay).toContain('max-width: 96px')
    expect(overlay).toContain('font-size: 13px')
  })
})

describe('knowledge universe final polish', () => {
  it('uses flexible label pills so landmark names are not truncated', () => {
    expect(overlay).toContain('width: auto')
    expect(overlay).toContain('max-width: 96px')
  })

  it('offsets projected labels below landmarks on close-ups', () => {
    expect(component).toContain('labelScreenY:')
    expect(component).toMatch(/props\.level === 'planet' \? \d+ : props\.level === 'island' \? \d+ : 16/)
  })

  it('uses a front-facing universe camera so the subject ring does not collapse', () => {
    expect(component).toContain('phi: Math.PI / 3.1')
  })

  it('uses a tighter close-up camera radius', () => {
    expect(component).toContain('island: { radiusScale: 0.74')
  })
})

describe('knowledge universe portrait composition', () => {
  it('uses a moderate portrait field of view', () => {
    expect(component).toContain('< 0.75 ? 62 : 52')
  })

  it('uses balanced overview radii', () => {
    expect(component).toContain('FRAMING_PROFILES')
    expect(component).toContain('fitRadiusToTargets')
  })

  it('keeps close-up labels near the island', () => {
    expect(component).toMatch(/const gap = props\.level === 'universe' \? 26 : props\.level === 'planet' \? \d+ : props\.level === 'island' \? \d+ : 16/)
  })
})

describe('knowledge universe final framing', () => {
  it('uses closer overview and close-up radii', () => {
    expect(component).toContain('FRAMING_PROFILES')
    expect(component).toContain('fitRadiusToTargets')
  })
})

describe('knowledge universe depth framing', () => {
  it('uses a higher camera for overview levels', () => {
    expect(component).toContain('FRAMING_PROFILES[props.level].phi')
    expect(component).toContain('radius * Math.cos(phi)')
    expect(component).toContain('radius * Math.sin(phi)')
  })
})

describe('knowledge universe close-up scale', () => {
  it('uses a tighter planet-view camera', () => {
    expect(component).toContain('const verticalFit = extent.y / (2 * Math.tan(vFov / 2)')
  })
})

describe('knowledge universe warm and cool lighting', () => {
  it('uses stronger warm key and cool fill lights', () => {
    expect(component).toContain("new DirectionalLight('#ffd8a0', 2.3)")
    expect(component).toContain("new DirectionalLight('#9ec8ff', 0.9)")
    expect(component).toContain('renderer.toneMapping = ACESFilmicToneMapping')
  })
})

describe('knowledge universe safe A fit', () => {
  it('never shrinks the universe fit below the aspect-aware bounds', () => {
    expect(component).toContain('universe: { radiusScale: 1.0, minRadius: 5.0')
    expect(component).toContain('FRAMING_SAFE_AREA')
  })
})

describe('knowledge universe final label placement', () => {
  it('fits the universe closer on portrait screens', () => {
    expect(component).toMatch(/universe: \{ radiusScale: 1\.0, minRadius: 5\.0, targetY: -0\.6, phi: Math\.PI \/ 3\.1 \}/)
  })

  it('places labels below islands and stages', () => {
    expect(component).toMatch(/const gap = props\.level === 'universe' \? 26 : props\.level === 'planet' \? \d+ : props\.level === 'island' \? \d+ : 16/)
    expect(component).toContain('MAX_LABEL_SHIFT_Y')
  })
})

describe('knowledge universe perspective-aware framing', () => {
  it('fits horizontal extent with horizontal FOV and screen-vertical extent with vertical FOV', () => {
    // Layouts face the camera on the X/Y plane, so screen-vertical extent is extent.y.
    expect(component).toContain('const horizontalFit = extent.x / (2 * Math.tan(hFov / 2)')
    expect(component).toContain('const verticalFit = extent.y / (2 * Math.tan(vFov / 2)')
    // The extent fit is only the starting radius; it is then refined against the real
    // projected silhouettes (see universeFraming.ts for the behavioural tests).
    expect(component).toContain('fitRadiusToTargets({')
  })
})

describe('knowledge universe final visible composition', () => {
  it('fits the full universe in portrait without cropping bottom planets', () => {
    expect(component).toMatch(/universe: \{ radiusScale: 1\.0/)
    expect(component).toContain('fitRadiusToTargets')
  })

  it('places planet labels below their spheres instead of on top', () => {
    expect(component).toContain("props.level === 'universe' ? 3.1 : 1.1")
    expect(component).toMatch(/const gap = props\.level === 'universe' \? 26 : props\.level === 'planet' \? \d+ : props\.level === 'island' \? \d+ : 16/)
  })
})

describe('UniverseScene framing profile', () => {
  it('uses explicit framing profiles for each level', () => {
    expect(component).toContain('FRAMING_PROFILES')
    expect(component).toMatch(/universe: \{ radiusScale: 1\.0/)
    expect(component).toMatch(/planet: \{ radiusScale: 1\.0/)
    expect(component).toContain("island: { radiusScale: 0.74")
  })
})

describe('knowledge universe full close-up framing', () => {
  it('frames the entire close-up island without clipping its sides', () => {
    expect(component).toContain('island: { radiusScale: 0.74')
    expect(component).toContain('minRadius: 2.2')
  })
})

describe('knowledge universe close-up center', () => {
  it('centers the close-up camera on the scaled island group', () => {
    expect(component).toContain("props.level === 'island'\n    ? new Vector3(0, focusCenter.y + profile.targetY, 0)")
  })
})

describe('knowledge universe level transitions', () => {
  it('lets the scene own framing during level changes', () => {
    const page = readFileSync(resolve(__dirname, '../../../../pages/learning/LearningCastle3DPage.vue'), 'utf8')
    expect(page).not.toContain('sceneRef.value?.focus')
    expect(page.split('sceneRef.value?.restore').length - 1).toBe(1)
  })
})

describe('knowledge universe real-data labels', () => {
  it('uses a multi-column fallback when the subject count exceeds the fixture', () => {
    expect(component).toContain("const useFallbackLabels = props.level === 'universe'")
    expect(component).toContain('screenXForFallback(index, rect.width, rect.height)')
    expect(component).toContain('screenYForFallback(index, rect.width, rect.height)')
  })
})

describe('knowledge universe label collision spacing', () => {
  it('avoids overlaps using the full label pill width', () => {
    expect(component).toMatch(/Math\.abs\(other\.screenX - labelX\) < collideX/)
    expect(component).toMatch(/Math\.abs\(other\.screenY - y\) < collideY/)
  })
})

describe('knowledge universe reference framing for A', () => {
  it('lifts the universe composition into the viewport and fills more width', () => {
    expect(component).toMatch(/universe: \{ radiusScale: 1\.0/)
    expect(component).toMatch(/targetY: (-0\.6|-1\.4)/)
  })

  it('moves overlapping labels horizontally as well as vertically', () => {
    expect(component).toContain('let labelX = useFallbackLabels ? label.fallbackScreenX : label.labelScreenX')
    expect(component).toContain('MAX_LABEL_SHIFT_X')
  })
})

describe('knowledge universe reference visual density', () => {
  it('fills more of the viewport at every level', () => {
    expect(component).toMatch(/universe: \{ radiusScale: 1\.0/)
    expect(component).toMatch(/targetY: (-0\.6|-1\.4)/)
    expect(component).toMatch(/planet: \{ radiusScale: 1\.0/)
    expect(component).toContain('island: { radiusScale: 0.74')
  })

  it('uses compact label pills while keeping the touch target', () => {
    expect(overlay).toContain('max-width: 96px')
    expect(overlay).toContain('font-size: 13px')
    expect(component).toMatch(/Math\.abs\(other\.screenX - labelX\) < collideX/)
  })

  it('uses brighter warm and cool lighting', () => {
    expect(component).toContain("new HemisphereLight('#e7efff', '#4b4a70', 1.0)")
    expect(component).toContain("const key = new DirectionalLight('#ffd8a0', 2.3)")
    expect(component).toContain("const fill = new DirectionalLight('#9ec8ff', 0.9)")
  })
})

describe('knowledge universe label viewport safety', () => {
  it('clamps horizontally shifted labels inside the viewport', () => {
    expect(component).toContain('Math.max(48, Math.min(rect.width - 48, labelX))')
  })

  it('places universe labels below islands instead of over them', () => {
    expect(component).toMatch(/props\.level === 'universe' \? 26 : props\.level === 'planet' \? \d+/)
  })
})

describe('knowledge universe A reference framing', () => {
  it('fills the panel with the staggered universe composition', () => {
    expect(component).toMatch(/universe: \{ radiusScale: 1\.0/)
    expect(component).toContain('minRadius: 5.0')
    expect(component).toMatch(/targetY: (-0\.6|-1\.4)/)
  })
})

describe('knowledge universe label displacement bounds', () => {
  it('never moves a label far from its own node', () => {
    expect(component).toContain('MAX_LABEL_SHIFT_X = 56')
    expect(component).toContain('MAX_LABEL_SHIFT_Y = 60')
  })
})

describe('knowledge universe safe framing and label lanes', () => {
  it('uses safe framing radii for all three levels', () => {
    expect(component).toMatch(/universe: \{ radiusScale: 1\.0/)
    expect(component).toContain('minRadius: 5.0')
    expect(component).toMatch(/targetY: (-0\.6|-1\.4)/)
    expect(component).toMatch(/planet: \{ radiusScale: 1\.0/)
    expect(component).toContain('island: { radiusScale: 0.74')
    expect(component).toContain('minRadius: 2.2')
  })

  it('keeps labels inside the viewport while avoiding overlap', () => {
    expect(component).toContain('Math.max(48, Math.min(rect.width - 48, labelX))')
    expect(component).toMatch(/Math\.abs\(other\.screenX - labelX\) < collideX/)
  })
})

describe('knowledge universe B close framing', () => {
  it('uses a tighter planet-view radius for the narrow island chain', () => {
    expect(component).toMatch(/planet: \{ radiusScale: 1\.0/)
    expect(component).toContain('minRadius: 4.0')
  })
})

describe('knowledge universe storybook sky', () => {
  it('adds soft cloud bands to the scene background', () => {
    expect(component).toContain('radial-gradient(ellipse 42% 10% at 14% 82%, rgb(226 218 246 / 30%)')
    expect(component).toContain('radial-gradient(ellipse 36% 8% at 86% 68%, rgb(238 226 250 / 24%)')
  })
})

describe('knowledge universe A labels', () => {
  it('anchors eight subject badges to their planets and keeps side lanes only for dense real data', () => {
    expect(component).toContain("const useFallbackLabels = props.level === 'universe' && world.pickTargets.length > 8")
  })
})

describe('knowledge universe A label lanes', () => {
  it('places universe labels in alternating side lanes', () => {
    expect(component).toContain("props.level === 'universe'")
    expect(component).toContain('const candidatesX = [0, 34, -34, 74, -74]')
    expect(component).toContain('const candidatesX = [0, 34, -34, 74, -74]')
  })
})

describe('knowledge universe near-node labels', () => {
  it('keeps A labels on the node side while preserving collision spacing', () => {
    expect(component).not.toContain('columnNextY')
    expect(component).toContain('const candidatesX = [0, 34, -34, 74, -74]')
    expect(component).toMatch(/Math\.abs\(other\.screenX - labelX\) < collideX/)
  })
})

describe('knowledge universe close-up framing', () => {
  it('uses a closer island camera radius', () => {
    expect(component).toContain("island: { radiusScale: 0.74")
    expect(component).toContain('minRadius: 2.2')
  })
})

describe('knowledge universe label proximity', () => {
  it('keeps A labels near their projected nodes with bounded collision shifts', () => {
    expect(component).toContain('const candidatesX = [0, 34, -34, 74, -74]')
    expect(component).toContain('MAX_LABEL_SHIFT_X')
    expect(component).toContain('MAX_LABEL_SHIFT_Y')
  })
})

describe('knowledge universe label node affinity', () => {
  it('offsets labels modestly toward the outer edge of each node', () => {
    expect(component).toContain('const candidatesX = [0, 34, -34, 74, -74]')
    expect(component).toMatch(/candidateY < minLabelY \|\| candidateY > (?:rect\.height - \d+|maxLabelY)/)
  })
})

describe('knowledge universe collision-aware near labels', () => {
  it('searches candidate offsets around each label before moving to a lane', () => {
    expect(component).toContain('const candidatesX = [0, 34, -34, 74, -74]')
    expect(component).toContain('const candidatesY = [0, -18, 18, -42, 42, -68, 68]')
  })
})

describe('knowledge universe numina runtime wiring', () => {
  it('prepares GLB assets and animates them from the existing frame callback', () => {
    expect(component).toContain('prepareNuminaAssets')
    expect(component).toContain('numinaAnimator?.update')
    expect(component).not.toContain('requestAnimationFrame(')
    expect(component).not.toContain('new WebGLRenderer')
  })
})

describe('knowledge universe portrait camera elevation', () => {
  it('uses a higher camera for planet and island depth', () => {
    expect(component).toContain('targetY: -1.4, phi: Math.PI / 4.4 }')
    expect(component).toContain('targetY: -0.6, phi: Math.PI / 3.6 }')
  })
})
