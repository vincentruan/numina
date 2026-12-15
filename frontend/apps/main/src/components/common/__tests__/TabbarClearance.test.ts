import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

// Bottom-fixed UI that sat just above the old 50px tabbar must clear the
// floating capsule through the shared --liquid-nav-* tokens, not a hardcoded
// 50px band.
const srcRoot = resolve(__dirname, '../../..')

function walk(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) {
      if (name === '__tests__' || name === 'node_modules') continue
      out.push(...walk(full))
    } else if (/\.(vue|ts|css)$/.test(name)) {
      out.push(full)
    }
  }
  return out
}

const files = walk(srcRoot)
const oldBand = 'calc(50px + env(safe-area-inset-bottom))'

describe('Main tabbar clearance contract', () => {
  it('no element still reserves the old 50px tabbar band', () => {
    const offenders = files.filter((file) => readFileSync(file, 'utf8').includes(oldBand))
    expect(offenders).toEqual([])
  })

  it('the layout reserves space through the shared reserve token', () => {
    const layout = readFileSync(join(srcRoot, 'layouts/MainLayout.vue'), 'utf8')
    expect(layout).toContain('padding-bottom: var(--liquid-nav-reserve)')
    expect(layout).toContain('bottom: var(--liquid-nav-occupied)')
  })

  it('bottom-fixed elements clear the capsule with the occupied token', () => {
    const fixed = [
      'components/ai-chat/InputBox.vue',
      'components/ai/AIChatBox.vue',
      'components/ai/AIChatSkeleton.vue',
      'components/ai/AIHubSkeleton.vue',
      'pages/AgentFormPage.vue',
      'pages/MCPFormPage.vue',
      'pages/SkillFormPage.vue',
      'pages/SkillsManagePage.vue',
      'pages/AgentsManagePage.vue',
      'components/asset/AssetListPanel.vue',
      'components/liability/LiabilityListPanel.vue',
      'components/wishes/WishListPanel.vue',
      'components/rental/RentalListPanel.vue',
      'components/travel/TravelTripPanel.vue',
      'pages/TravelDetailPage.vue',
    ]
    for (const rel of fixed) {
      expect(readFileSync(join(srcRoot, rel), 'utf8')).toContain('var(--liquid-nav-occupied)')
    }
  })

  it('the AI input and its skeletons sit one nav gap above the capsule', () => {
    const ai = [
      'components/ai-chat/InputBox.vue',
      'components/ai/AIChatBox.vue',
      'components/ai/AIChatSkeleton.vue',
      'components/ai/AIHubSkeleton.vue',
    ]
    for (const rel of ai) {
      expect(readFileSync(join(srcRoot, rel), 'utf8')).toContain(
        'calc(var(--liquid-nav-occupied) + var(--liquid-nav-gap))',
      )
    }
    // The expanded textarea subtracts the effective safe area (Capacitor
    // injected property or env), never raw env() which would double it.
    const input = readFileSync(join(srcRoot, 'components/ai-chat/InputBox.vue'), 'utf8')
    expect(input).toContain('var(--liquid-nav-gap) - var(--liquid-nav-safe-area)')
    expect(input).not.toContain('calc(66vh - 120px - var(--liquid-nav-gap) - env(safe-area-inset-bottom))')
  })

  it('AI page bottom padding grows by the nav gap', () => {
    expect(readFileSync(join(srcRoot, 'components/ai/WelcomePage.vue'), 'utf8')).toContain(
      'calc(180px + var(--liquid-nav-gap))',
    )
    expect(readFileSync(join(srcRoot, 'pages/AIHubPage.vue'), 'utf8')).toContain(
      'calc(180px + var(--liquid-nav-gap))',
    )
  })

  it('no FAB keeps a hardcoded 72/80px tabbar band', () => {
    const offenders = files.filter((file) => {
      const src = readFileSync(file, 'utf8')
      return /bottom:\s*calc\((72|80)px \+ env\(safe-area-inset-bottom\)\)/.test(src)
    })
    expect(offenders).toEqual([])
  })

  it('shared geometry constants stay in sync with the CSS tokens', () => {
    const shared = resolve(__dirname, '../../../../../../packages/shared/src/liquid-tabbar')
    const css = readFileSync(join(shared, 'liquid-tabbar.css'), 'utf8')
    const geometry = readFileSync(join(shared, 'geometry.ts'), 'utf8')
    const token = (name: string) => {
      const m = css.match(new RegExp(`--liquid-nav-${name}:\\s*(\\d+)px`))
      return m ? Number(m[1]) : null
    }
    const constant = (name: string) => {
      const m = geometry.match(new RegExp(`${name} = (\\d+)`))
      return m ? Number(m[1]) : null
    }
    expect(token('height')).toBe(constant('LIQUID_NAVBAR_HEIGHT_PX'))
    expect(token('gap')).toBe(constant('LIQUID_NAVBAR_GAP_PX'))
    expect(token('inset')).toBe(constant('LIQUID_NAVBAR_INSET_PX'))
    expect(token('padding')).toBe(constant('LIQUID_NAVBAR_PADDING_PX'))
    expect(token('gap')).not.toBeNull()
    expect(css).toMatch(/--liquid-nav-compact-height:\s*54px/)
    expect(css).not.toMatch(/(?<![-\w])height:\s*54px/)
  })
})
