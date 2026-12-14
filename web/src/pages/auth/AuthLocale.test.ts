import { beforeEach, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { setupGuards } from '@/router/guards'
import { authApi } from '@/api/authApi'
import RegisterView from './RegisterView.vue'
import LoginView from './LoginView.vue'
import ForgotPasswordView from './ForgotPasswordView.vue'

vi.mock('@/api/authApi', () => ({ authApi: { register: vi.fn(), login: vi.fn() } }))

async function open(path: string) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/lk', name: 'lk-dashboard', component: { template: '<div />' }, meta: { requiresAuth: true } },
    { path: '/login', name: 'login', component: LoginView, meta: { title: 'Войти' } },
    { path: '/register', name: 'register', component: RegisterView, meta: { title: 'Регистрация' } },
    { path: '/forgot-password', name: 'forgot-password', component: ForgotPasswordView },
  ] })
  setupGuards(router)
  await router.push(path)
  const view = mount(RouterView, { global: { plugins: [pinia, router] } })
  return { view, router }
}

beforeEach(() => { localStorage.clear(); vi.clearAllMocks() })

it('keeps English after the protected account redirect, registration, recovery and return', async () => {
  const { view, router } = await open('/lk?lang=en')
  expect(router.currentRoute.value.query.redirect).toBe('/lk?lang=en')
  expect(view.text()).toContain('Remember me')
  expect(document.documentElement.lang).toBe('en')
  await view.get('button[aria-label="Show password"]').trigger('click')
  expect(view.get('#password').attributes('type')).toBe('text')
  await view.get('a[href="/register?lang=en"]').trigger('click')
  await flushPromises()
  expect(document.title).toContain('Create an account')
  expect(view.text()).toContain('Confirm password')
  expect(view.text()).not.toMatch(/[а-яё]/i)
  await view.get('a[href="/login?lang=en"]').trigger('click')
  await flushPromises()
  await view.get('a[href="/forgot-password?lang=en"]').trigger('click')
  await flushPromises()
  expect(view.text()).toContain('Send reset link')
  expect(view.get('a').attributes('href')).toBe('/login?lang=en')
  await router.push('/login')
  expect(document.documentElement.lang).toBe('ru')
  expect(view.text()).toContain('Вход')
  view.unmount()
})

it('translates registration errors on a direct English link and keeps Russian as default', async () => {
  const { view, router } = await open('/register?lang=en')
  vi.mocked(authApi.register).mockRejectedValueOnce({ isAxiosError: true, response: {
    status: 422, data: { errors: { email: ['Введите корректный email.'], password: ['Пароли не совпадают. Повторите пароль.'] } },
  } })
  await view.get('form').trigger('submit')
  await flushPromises()
  expect(view.text()).toContain('Enter a valid email address.')
  expect(view.text()).toContain('Passwords do not match')
  await router.push('/register?lang=de')
  expect(view.text()).toContain('Регистрация')
  view.unmount()
})
