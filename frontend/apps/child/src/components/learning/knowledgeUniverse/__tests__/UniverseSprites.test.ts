import { describe, expect, it } from 'vitest'
import { SRGBColorSpace, Texture, type TextureLoader } from 'three'
import { UNIVERSE_SPRITES } from '../spriteManifest'
import { loadUniverseSprites, type UniverseSpriteTexture } from '../UniverseSprites'

type FakeLoader = Pick<TextureLoader, 'load'>

function imageTexture(): UniverseSpriteTexture {
  return new Texture({} as HTMLImageElement) as UniverseSpriteTexture
}

function loaderThatLoads(): FakeLoader {
  return {
    load(url, onLoad) {
      const texture = imageTexture()
      texture.name = url
      onLoad?.(texture)
      return texture
    },
  } as FakeLoader
}

describe('loadUniverseSprites', () => {
  it('loads every manifest sprite keyed by stable sprite id', async () => {
    const loaded = await loadUniverseSprites(loaderThatLoads())
    expect(loaded.size).toBe(UNIVERSE_SPRITES.length)
    for (const entry of UNIVERSE_SPRITES) {
      const texture = loaded.get(entry.id)
      expect(texture).toBeDefined()
      expect(texture!.name).toContain(entry.image)
      expect(texture!.colorSpace).toBe(SRGBColorSpace)
    }
  })

  it('keeps loading the remaining sprites when one image fails', async () => {
    const loader = {
      load(url, onLoad, _onProgress, onError) {
        if (url.includes('subject-chinese.png')) {
          onError?.(new Error('missing sprite'))
          return imageTexture()
        }
        const texture = imageTexture()
        texture.name = url
        onLoad?.(texture)
        return texture
      },
    } as FakeLoader
    const loaded = await loadUniverseSprites(loader)
    expect(loaded.has('subject-chinese')).toBe(false)
    expect(loaded.has('subject-mathematics')).toBe(true)
    expect(loaded.size).toBe(UNIVERSE_SPRITES.length - 1)
  })
})
