<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { isAxiosError } from 'axios'
import AuthCard from '@/components/auth/AuthCard.vue'
import { authApi } from '@/api/authApi'
import { useAuthLocale } from '@/components/auth/useAuthLocale'

const { t, link, serverText } = useAuthLocale()

const route = useRoute()
const pending = ref(false)
const success = ref(false)
const message = ref('')
const signedPath = computed(() => typeof route.query.verification === 'string' ? route.query.verification : '')
async function confirm(): Promise<void> {
  pending.value = true
  message.value = ''
  try {
    const result = await authApi.verifyEmail(signedPath.value)
    message.value = serverText(result.message, 'Your email has been verified.')
    success.value = true
  } catch (error) {
    message.value = isAxiosError<{ message: string }>(error)
      ? serverText(error.response?.data.message ?? 'Не удалось связаться с сервером. Проверьте подключение и попробуйте снова.',
        'Could not verify your email. Check the link or request a new email.')
      : t('Ссылка недействительна. Запросите новое письмо на экране входа.')
  } finally { pending.value = false }
}
</script>
<template>
  <AuthCard :title="t('Подтверждение почты')">
    <div class="auth-form">
      <p v-if="message" role="status">{{ message }}</p>
      <template v-if="!success">
        <p>{{ t('Нажмите кнопку, чтобы завершить регистрацию в «Напоминалках».') }}</p>
        <button class="auth-submit" :disabled="pending" @click="confirm">{{ pending ? t('Подтверждение…') : t('Подтвердить почту') }}</button>
      </template>
      <p v-else>{{ t('Теперь можно вернуться в мобильное приложение или войти на сайте.') }}</p>
      <RouterLink class="auth-link" :to="link('login')">{{ t('Перейти ко входу') }}</RouterLink>
    </div>
  </AuthCard>
</template>
