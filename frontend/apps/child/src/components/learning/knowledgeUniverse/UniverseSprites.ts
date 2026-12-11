/** Transparent prerendered sprite loading for knowledge-universe art. */
import { SRGBColorSpace, Texture, TextureLoader } from 'three'
import { UNIVERSE_SPRITES } from './spriteManifest'

export type UniverseSpriteTexture = Texture<HTMLImageElement>

export interface UniverseSpriteLoader {
  load(
    url: string,
    onLoad?: (texture: UniverseSpriteTexture) => void,
    onProgress?: (event: ProgressEvent) => void,
    onError?: (error: unknown) => void,
  ): unknown
}

export type UniverseSpriteTextures = Map<string, UniverseSpriteTexture>

function spriteUrl(image: string): string {
  const base = import.meta.env.BASE_URL || '/'
  return `${base.replace(/\/$/, '')}/models/knowledge-universe/${image}`
}

/** Sprite failures are non-fatal: the scene keeps its real-time low-poly art. */
export async function loadUniverseSprites(
  loader: UniverseSpriteLoader = new TextureLoader(),
): Promise<UniverseSpriteTextures> {
  const textures: UniverseSpriteTextures = new Map()
  await Promise.all(UNIVERSE_SPRITES.map((entry) => new Promise<void>((resolve) => {
    loader.load(
      spriteUrl(entry.image),
      (texture) => {
        texture.colorSpace = SRGBColorSpace
        textures.set(entry.id, texture)
        resolve()
      },
      undefined,
      () => resolve(),
    )
  })))
  return textures
}
