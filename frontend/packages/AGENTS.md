# frontend/packages/AGENTS.md

Shared packages. Inherits [`frontend/AGENTS.md`](../AGENTS.md) for common constraints.

Code changes here affect both `apps/main` and `apps/child`.

## Packages

| Package | Purpose | Has Vue/Pinia? |
|---------|---------|----------------|
| `@numina/auth` | Auth components, stores, axios wiring | Yes |
| `@numina/math` | Pure math/business-logic functions | No — framework-free |
| `@numina/assets` | Shared icons, images, empty-state illustrations | No — URL/raw exports |
| `@numina/shared` | SSE parsing utilities and shared helpers | No — framework-free |

## `@numina/auth` Exports

Import from `@numina/auth`:

| Export | Type | Purpose |
|--------|------|---------|
| `useAuthStore` | Pinia store | Main app auth (login, logout, token refresh) |
| `useChildAuthStore` | Pinia store | Child app auth (PIN login, step-1/step-2) |
| `configureAuthHttp` | Function | Wire axios instance — call in `main.ts` first |
| `AuthStep1Form` | Component | Step-1 login form |
| `TrustedDeviceCard` | Component | Trusted device management |
| `LoadingOverlay` | Component | Full-screen loading |
| `useLoadingOverlay` | Composable | Show/hide overlay |
| `getUser`/`setUser`/`removeUser`/`clearAuth` | Utils | LocalStorage helpers |
| `getDeviceFingerprint` | Util | Browser fingerprint |

### Auth Key Invariants

- **Don't import Vant directly** — leave to consuming app's auto-import

## `@numina/math` Exports

Import from `@numina/math`:

| Export | Kind | Purpose |
|--------|------|---------|
| `daysEstimate` | Function | Days-to-target reachability |
| `previewSpend` | Function | Opportunity-cost preview |
| `reachabilityTint` | Function | Map result to UI tint (`green`/`yellow`/`red`) |
| `YELLOW_BOUNDARY_DAYS` | Constant | Green→yellow threshold |
| `PrioritySimulationEntry`, `LedgerEntry`, `ReachabilityTint`, `SpendDelta`, `SpendPreview` | Types | Trust-contract types |

### Math Key Invariants

- **Pure functions only** — no Vue/Pinia/axios/localStorage/Date.now()
- **Trust-contract math** — identical results in both apps; changing semantics is breaking
- **Test-first** — colocated `*.test.ts`, failing test before impl
- **No framework imports** — `package.json` has no `peerDependencies`

## `@numina/assets` Exports

Subpath exports — each category is tree-shaken independently by Vite. Only imported assets are included in the build.

| Subpath | Import kind | Purpose |
|---------|-------------|---------|
| `@numina/assets/icons` | `?url` → string URL | Shared SVG/PNG icons |
| `@numina/assets/images` | `?url` → string URL | Shared raster images (PNG, JPG) |
| `@numina/assets/empty-states` | `?raw` → string | Empty-state SVG illustrations (for `v-html`) |

### Assets Usage

```ts
// URL import → <img :src="iconUrl" />
import { someIcon } from '@numina/assets/icons'

// Raw SVG → <div v-html="someSvg" />
import { noTasksSvg } from '@numina/assets/empty-states'
```

### Assets Key Invariants

- **Tree-shaken** — only referenced assets enter the build; unreferenced ones cost zero
- **Git LFS** — all binary assets tracked via existing `.gitattributes` rules
- **No build step** — like auth/math, exports raw TS + Vite `?url`/`?raw` suffixes

## `@numina/shared` Exports

Import from `@numina/shared`:

| Export | Kind | Purpose |
|--------|------|---------|
| `readSSEStream` | Function | SSE stream reader (used by AI task pages) |
| `SSEStreamHandlers` | Type | SSE handler callbacks interface |
| `hasChineseChars` | Function | Detect Chinese characters in text (used for translation button visibility) |

### Shared Key Invariants

- **Root exports stay framework-free** — no Vue/Pinia/axios/localStorage in the `@numina/shared` root barrel
- **The `liquid-tabbar` submodule is the Vue carve-out** — its composable imports Vue as a peer dependency declared in `package.json`; no other module may import Vue without amending this rule
- **No Vant dependency** — the package never imports Vant or declares it in `package.json`
- **Explicit subpaths** — consumers import the composable from `@numina/shared/liquid-tabbar` and the plain stylesheet from `@numina/shared/liquid-tabbar/liquid-tabbar.css`; only the CSS file is a browser asset

## Links

- Parent [`AGENTS.md`](../AGENTS.md) — frontend workspace constraints