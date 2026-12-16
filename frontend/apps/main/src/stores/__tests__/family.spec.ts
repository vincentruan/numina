import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useFamilyStore } from '@/stores/family'
import * as familyApi from '@/api/family'

vi.mock('@/api/family', () => ({
  getFamily: vi.fn(),
  getFamilySettings: vi.fn(),
}))

describe('useFamilyStore AI feature settings', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('does not enable dashboard AI cards before settings load', () => {
    const store = useFamilyStore()

    expect(store.settingsLoaded).toBe(false)
    expect(store.financeCoachEnabled).toBeNull()
    expect(store.narrativeEnabled).toBeNull()
    expect(store.literacyEnabled).toBeNull()
  })

  it('loads dashboard AI feature flags from family settings', async () => {
    vi.mocked(familyApi.getFamilySettings).mockResolvedValue({
      data: {
        coin_copper_to_silver: 10,
        coin_silver_to_gold: 10,
        education_reward_enabled: false,
        coin_to_yuan_rate: 1,
        ai_enabled: true,
        finance_coach_enabled: false,
        narrative_enabled: false,
        literacy_enabled: true,
      },
    } as never)

    const store = useFamilyStore()
    await store.loadCoinConfig()

    expect(store.settingsLoaded).toBe(true)
    expect(store.financeCoachEnabled).toBe(false)
    expect(store.narrativeEnabled).toBe(false)
    expect(store.literacyEnabled).toBe(true)
  })

  it('keeps dashboard AI cards gated when settings loading fails', async () => {
    vi.mocked(familyApi.getFamilySettings).mockRejectedValue(new Error('network'))

    const store = useFamilyStore()
    await store.loadCoinConfig()

    expect(store.settingsLoaded).toBe(false)
    expect(store.financeCoachEnabled).toBeNull()
    expect(store.narrativeEnabled).toBeNull()
    expect(store.literacyEnabled).toBeNull()
  })
})
