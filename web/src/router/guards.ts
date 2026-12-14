import type { Router } from 'vue-router'

import { authTitle } from '@/components/auth/useAuthLocale'
import { useAuthStore } from '@/stores/authStore'

const GUEST_ROUTES = new Set(['login', 'register', 'forgot-password', 'reset-password'])

/**
 * Подключает navigation guards:
 * - requireAuth: маршруты с meta.requiresAuth недоступны без токена → /login.
 * - requireAdmin: маршруты с meta.requiresAdmin недоступны не-админам → /lk.
 * - requireGuest: аутентифицированный пользователь на /login|/register → /lk.
 */
export function setupGuards(router: Router): void {
  router.beforeEach((to) => {
    const auth = useAuthStore()

    const requiresAuth = to.matched.some((record) => record.meta.requiresAuth)
    const requiresAdmin = to.matched.some((record) => record.meta.requiresAdmin)

    if (requiresAuth && !auth.isAuthenticated) {
      return { name: 'login', query: { redirect: to.fullPath, ...(to.query.lang === 'en' && { lang: 'en' }) } }
    }

    if (requiresAdmin && !auth.isAdmin) {
      return { name: 'lk-dashboard' }
    }

    if (typeof to.name === 'string' && GUEST_ROUTES.has(to.name) && auth.isAuthenticated) {
      return { name: 'lk-dashboard' }
    }

    const authPage = typeof to.name === 'string' && (GUEST_ROUTES.has(to.name) || to.name === 'verify-email')
    const english = authPage && to.query.lang === 'en'
    document.documentElement.lang = english ? 'en' : 'ru'
    if (to.meta.title) {
      const title = english ? authTitle(to.meta.title) : to.meta.title
      document.title = `${title} — Reminders App`
    }

    return true
  })
}
