import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const source = readFileSync(
  resolve(__dirname, 'ChildAvatarPicker.vue'),
  'utf8',
)

describe('ChildAvatarPicker layout', () => {
  it('keeps a phone-sized picker width so wide viewports cannot stretch icon cells', () => {
    expect(source).toMatch(/\.avatar-picker\s*\{[^}]*width:\s*min\(100%,\s*480px\)/s)
  })

  it('separates scroll container from grid and avoids fixed 6-column stretch', () => {
    expect(source).toContain('class="icon-grid-scroll"')
    expect(source).toMatch(/\.icon-grid-scroll\s*\{[^}]*overflow-y:\s*auto/s)
    expect(source).toMatch(/\.icon-grid\s*\{[^}]*grid-template-columns:\s*repeat\(6,\s*minmax\(0,\s*1fr\)\)/s)
    expect(source).toMatch(/\.icon-grid\s*\{[^}]*grid-auto-rows:\s*min-content/s)
  })
})
