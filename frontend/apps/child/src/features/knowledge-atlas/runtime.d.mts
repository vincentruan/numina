import type { AtlasSnapshot, AtlasHandlers, AtlasController } from './types'

// The runtime additionally accepts an `ascend` handler for pinch-out navigation.
// `AtlasHandlers` (the host business contract in types.ts) is left unchanged so
// this task does not alter another task's file; only the runtime's own mount
// signature is widened here.
export function mountKnowledgeAtlas(
  host: HTMLElement,
  snapshot: AtlasSnapshot,
  handlers: AtlasHandlers & { ascend?: () => void },
): AtlasController
