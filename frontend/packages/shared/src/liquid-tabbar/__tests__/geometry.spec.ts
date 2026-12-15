import { describe, expect, it } from 'vitest'
import {
  LIQUID_NAVBAR_DESKTOP_MAX_WIDTH_PX,
  LIQUID_NAVBAR_GAP_PX,
  LIQUID_NAVBAR_HEIGHT_PX,
  LIQUID_NAVBAR_INSET_PX,
  LIQUID_NAVBAR_PADDING_PX,
} from '../geometry'

describe('liquid tabbar geometry constants', () => {
  it('uses the floating capsule measurements', () => {
    expect(LIQUID_NAVBAR_HEIGHT_PX).toBe(64)
    expect(LIQUID_NAVBAR_GAP_PX).toBe(8)
    expect(LIQUID_NAVBAR_INSET_PX).toBe(12)
    expect(LIQUID_NAVBAR_PADDING_PX).toBe(5)
    expect(LIQUID_NAVBAR_DESKTOP_MAX_WIDTH_PX).toBe(520)
  })

})
