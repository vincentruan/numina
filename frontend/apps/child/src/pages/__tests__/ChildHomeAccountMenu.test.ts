/** Regression: account menu navigation must not remove Vant popup DOM behind Vue's back. */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const sourcePath = resolve(process.cwd(), 'src/pages/ChildHomePage.vue')

describe('ChildHomePage account menu', () => {
  it('uses the real display name for the avatar fallback', () => {
    const source = readFileSync(sourcePath, 'utf8')
    const accountAvatar = source.match(/class="home-account-button"[\s\S]*?<UserAvatar([\s\S]*?)\/>/)?.[1] ?? ''
    expect(accountAvatar).toContain(':display-name="displayName"')
  })

  it('closes the popup through Vue state without manually removing DOM nodes', () => {
    const source = readFileSync(sourcePath, 'utf8')
    expect(source).not.toContain(".account-menu-popup')?.remove()")
    expect(source).not.toContain(".account-menu-overlay')?.remove()")
  })
})
