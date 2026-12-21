import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore, useChildAuthStore, setUser } from '@numina/auth'
import { toChildUser } from '@/utils/childSession'
import { useLocale } from '@/utils/locale'
import { getMainBaseUrl } from '@/utils/mainApp'
import NProgress from 'nprogress'
import 'nprogress/nprogress.css'
import { globalLoadingCount, completeGlobalLoading, registerRouterTimeout, markRouterNprogressActive } from '@/composables/usePageLoading'

NProgress.configure({ showSpinner: true, parent: '#app' })

// Child routes — all require authentication, redirect to unified login if not authenticated
const GUEST_ROUTES: string[] = []

/**
 * Normalise legacy castle-3d deep links into the unified atlas query.
 * `new=<topicId>` was the old C-level entry; the atlas reads `topic`.
 */
export function atlasRedirectQuery(query: Record<string, unknown>): Record<string, string> {
  const next: Record<string, string> = { view: 'atlas' }
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) next[key] = String(value)
  }
  if (!next.topic && next.new) {
    next.topic = next.new
    delete next.new
  }
  return next
}

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  scrollBehavior: () => ({ top: 0 }),
  routes: [
    // Authenticated child routes
    {
      path: '/',
      component: () => import('@/layouts/ChildLayout.vue'),
      children: [
        {
          path: '',
          name: 'ChildHome',
          component: () => import('@/pages/ChildHomePage.vue'),
          meta: { hasSkeleton: true }
        },
        {
          path: 'tasks',
          name: 'ChildTasks',
          component: () => import('@/pages/ChildTasksPage.vue'),
          meta: { hasSkeleton: true }
        },
        {
          path: 'ledger',
          name: 'ChildLedger',
          component: () => import('@/pages/ChildLedgerPage.vue'),
          meta: { hasSkeleton: true }
        },
        {
          path: 'wishes',
          name: 'ChildWishes',
          component: () => import('@/pages/ChildWishesPage.vue'),
          meta: { hasSkeleton: true }
        },
        {
          path: 'wishes/new',
          name: 'ChildWishCreate',
          component: () => import('@/pages/ChildWishCreatePage.vue'),
        },
        {
          path: 'wishes/:id',
          name: 'ChildWishDetail',
          component: () => import('@/pages/ChildWishDetailPage.vue'),
          meta: { hasSkeleton: true }
        },
        {
          path: 'assets/:id',
          name: 'ChildAssetDetail',
          component: () => import('@/pages/ChildAssetDetailPage.vue'),
          meta: { hasSkeleton: true }
        },
        {
          path: 'treasures',
          name: 'ChildTreasures',
          component: () => import('@/pages/ChildTreasuresPage.vue'),
          meta: { hasSkeleton: true }
        },
        {
          path: 'blind-box',
          redirect: '/treasures',
        },
        {
          path: 'calendar/day',
          name: 'ChildDayDetail',
          component: () => import('@/pages/ChildDayDetailPage.vue'),
          meta: { hasSkeleton: true }
        },
        {
          path: 'scenario',
          name: 'ChildScenario',
          component: () => import('@/pages/ChildScenarioPage.vue'),
        },
        {
          path: 'badges',
          name: 'ChildBadges',
          component: () => import('@/pages/ChildBadgesPage.vue'),
        },
        {
          path: 'learning/onboarding',
          name: 'LearningOnboarding',
          component: () => import('@/pages/learning/LearningOnboardingPage.vue'),
          meta: { hasSkeleton: false },
        },
        {
          path: 'learning',
          name: 'LearningMap',
          component: () => import('@/pages/learning/LearningMapPage.vue'),
          meta: { hasSkeleton: true },
        },
        {
          path: 'learning/topic/:id',
          name: 'LearningTopic',
          component: () => import('@/pages/learning/LearningTopicPage.vue'),
          meta: { hasSkeleton: true },
        },
        {
          path: 'learning/session/:id',
          name: 'LearningSession',
          component: () => import('@/pages/learning/LearningSessionPage.vue'),
          meta: { hasSkeleton: true },
        },
        {
          path: 'learning/practice/:topicId',
          name: 'PracticeSession',
          component: () => import('@/pages/learning/PracticeSessionPage.vue'),
          meta: { hasSkeleton: true },
        },
        {
          path: 'learning/path/:id',
          name: 'LearningPath',
          component: () => import('@/pages/learning/LearningPathPage.vue'),
          meta: { hasSkeleton: true },
        },
        {
          path: 'learning/progress',
          name: 'LearningProgress',
          component: () => import('@/pages/learning/LearningProgressPage.vue'),
          meta: { hasSkeleton: true },
        },
        {
          path: 'learning/smart-tutor/:sessionId',
          name: 'SmartTutor',
          component: () => import('@/pages/learning/SmartTutorPage.vue'),
          meta: { hasSkeleton: true },
        },
        {
          path: 'learning/teach-back/:topicId',
          name: 'TeachBack',
          component: () => import('@/pages/learning/TeachBackPage.vue'),
          meta: { hasSkeleton: true },
        },
        {
          // Legacy 2D castle. Keep the URL alive but land on the unified
          // learning shell, so old links and saved bookmarks share one entry.
          path: 'learning/castle',
          redirect: (to) => ({ path: '/learning', query: { ...to.query, view: 'atlas' } }),
        },
        {
          // Legacy Atlas / castle-3d and universe URLs. The unified shell owns
          // the atlas view now; keep the query so A/B/C deep links still work.
          // `new=<topicId>` was the castle-3d deep-link parameter; map it to the
          // atlas's `topic` so old notifications and bookmarks still land on C.
          path: 'learning/castle-3d',
          redirect: (to) => ({
            path: '/learning',
            query: atlasRedirectQuery(to.query),
          }),
        },
        {
          path: 'learning/universe',
          redirect: (to) => ({ path: '/learning', query: { ...to.query, view: 'atlas' } }),
        },
        {
          // The standalone 3D ocean page is retired in favour of the unified
          // atlas view, which uses the same taxonomy and interaction rules.
          // Reuse the atlas query normalisation so old ocean bookmarks land
          // on the universe at the same depth.
          path: 'learning/ocean-3d',
          redirect: (to) => ({ path: '/learning', query: atlasRedirectQuery(to.query) }),
        },
        {
          path: 'manifesto/sign',
          name: 'ManifestoSigning',
          component: () => import('@/pages/ManifestoSigningPage.vue'),
        },
        {
          path: 'settings',
          name: 'ChildSettings',
          component: () => import('@/pages/ChildSettingsPage.vue'),
        },
        {
          path: 'settings/profile',
          name: 'ChildProfileEdit',
          component: () => import('@/pages/ChildProfileEditPage.vue'),
        },
      ],
    },
    // Catch-all redirect — must stay within child app
    // Redirect to child home, which will trigger auth check if needed.
    // Use router-internal '/' (resolves to URL /child/ via history base);
    // '/child/' here would be parsed as /child/child/, retriggering this rule infinitely.
    {
      path: '/:pathMatch(.*)*',
      redirect: '/',
    },
  ],
})

// Cache the child session verification result to avoid repeated API calls
let childSessionVerified = false
let verificationInProgress = false

/**
 * Verify child session via API (cookie-based, works across ports in dev mode).
 * Returns true if user is authenticated with role='child'.
 */
async function verifyChildSession(): Promise<boolean> {
  // Return cached result if already verified
  if (childSessionVerified) {
    return true
  }

  // Avoid concurrent verification calls
  if (verificationInProgress) {
    return false
  }

  verificationInProgress = true
  try {
    const authStore = useAuthStore()
    const childAuthStore = useChildAuthStore()
    const user = await authStore.fetchChildMe()
    if (user?.role === 'child') {
      // Populate childAuthStore so child components can access childUser
      childAuthStore.childUser = toChildUser(user, useLocale().currentLocale.value)
      // Cache user in child app's localStorage for subsequent checks
      setUser(user)
      childSessionVerified = true
      return true
    }
    return false
  } catch {
    // API call failed - user not authenticated
    return false
  } finally {
    verificationInProgress = false
  }
}

/**
 * Whether this child has been past learning onboarding.
 *
 * Progress is the cheap signal — any row means the child has practised, and
 * the map page fetches that index anyway, so the common path costs no extra
 * round trip. It is not equivalent to the onboarding flag, though:
 * `POST /onboarding/complete` sets the flag without creating progress rows, so
 * a child who finished onboarding and left before practising has the flag and
 * no rows. Treat that case as onboarded too — diverting it would bounce off
 * the onboarding page (which reads the flag and redirects home) with no route
 * into the map.
 */
export async function isLearningOnboarded(): Promise<boolean> {
  const { getMyLearningMapIndex, getMyLearningStats } = await import('@/api/learning')
  const index = await getMyLearningMapIndex()
  if (index.length > 0) return true
  return (await getMyLearningStats()).onboarding_completed
}

router.beforeEach(async (to, _from, next) => {
  NProgress.start()
  markRouterNprogressActive()

  // Learning onboarding guard. The sessionStorage flag short-circuits repeat
  // visits; otherwise isLearningOnboarded() decides (see its docstring for
  // why an empty progress index alone is not proof of a new child).
  if (to.name === 'LearningMap' && !sessionStorage.getItem('learning_onboarding_done')) {
    try {
      if (!(await isLearningOnboarded())) {
        next({ name: 'LearningOnboarding' })
        return
      }
      sessionStorage.setItem('learning_onboarding_done', '1')
    } catch {
      // Non-blocking: proceed without guard on API failure
    }
  }

  // Check cached localStorage first (fast path)
  const authStore = useAuthStore()
  const cachedUser = authStore.user

  // If we already have a cached child user, proceed without API call
  if (cachedUser?.role === 'child') {
    // Cached user is the only profile source on a refresh: hydrate the UI store.
    // The persisted UI locale is authoritative for the active session; a stale
    // cached profile language would keep taxonomy lookups on the old locale.
    const language = useLocale().currentLocale.value
    cachedUser.language = language
    setUser(cachedUser)
    useChildAuthStore().childUser = toChildUser(cachedUser, language)
    next()
    return
  }

  // Need to verify session via API (first entry or localStorage empty)
  const isChildSession = await verifyChildSession()

  if (!isChildSession) {
    // Clean up NProgress before external redirect
    NProgress.done()
    // Build redirect URL preserving the original path
    const redirectPath = to.path !== '/' ? `/child${to.path}` : '/child/'
    const baseUrl = getMainBaseUrl()
    window.location.href = `${baseUrl}/login?redirect=${encodeURIComponent(redirectPath)}`
    next(false)
    return
  }

  next()
})

router.afterEach((_to) => {
  // Unified lifecycle: all pages go through the same safety timeout.
  // Pages that call increment() within the timeout take over NProgress control;
  // pages that call complete() (skeleton pages) dismiss NProgress immediately.
  // Pages without async work auto-complete via this timeout.
  const timeoutId = setTimeout(() => {
    completeGlobalLoading()
  }, 200)
  registerRouterTimeout(timeoutId)
})

export default router
