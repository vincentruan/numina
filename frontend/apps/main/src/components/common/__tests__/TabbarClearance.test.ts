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
    ]
    for (const rel of fixed) {
      expect(readFileSync(join(srcRoot, rel), 'utf8')).toContain('var(--liquid-nav-occupied)')
    }
  })
})
