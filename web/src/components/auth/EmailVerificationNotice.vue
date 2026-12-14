<script setup lang="ts">
import { ref } from 'vue'
import { isAxiosError } from 'axios'
import { authApi } from '@/api/authApi'
import { useAuthLocale } from '@/components/auth/useAuthLocale'

const { t, serverText } = useAuthLocale()

const props = defineProps<{ email: string; password: string; message?: string }>()
const pending = ref(false)
const feedback = ref('')
async function resend(): Promise<void> {
  pending.value = true
  feedback.value = ''
  try {
    const result = await authApi.resendVerification({ email: props.email, password: props.password })
    feedback.value = serverText(result.message, 'Check your email for the verification link.')
  } catch (error) {
    feedback.value = isAxiosError<{ message: string }>(error)
      ? serverText(error.response?.data.message ?? 'Не удалось отправить письмо. Проверьте подключение и попробуйте снова.',
        'Could not send the email. Please try again later.')
      : t('Не удалось отправить письмо. Попробуйте позже.')
  } finally { pending.value = false }
}
</script>
<template>
  <section class="auth-form" :aria-label="t('Подтверждение почты')">
    <h2>{{ t('Подтвердите почту') }}</h2>
    <p>{{ email }}</p>
    <p>{{ message ? serverText(message, 'Follow the link in your email to verify your address.') : t('Откройте письмо, подтвердите почту по ссылке, затем вернитесь и войдите.') }}</p>
    <p>{{ t('Проверьте папку «Спам». Ссылка действует 60 минут.') }}</p>
    <p v-if="feedback" role="status">{{ feedback }}</p>
    <button type="button" class="auth-submit" :disabled="pending" @click="resend">
      {{ pending ? t('Отправка…') : t('Отправить письмо повторно') }}
    </button>
  </section>
</template>
