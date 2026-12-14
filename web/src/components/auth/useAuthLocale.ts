import { inject } from 'vue'
import { routeLocationKey } from 'vue-router'

const messages = {
  'Напоминалки': 'Napominalky',
  'Личный кабинет': 'My account',
  'Напоминания, задачи и списки покупок — всё под рукой в одном личном кабинете.': 'Your reminders, tasks and shopping lists in one place.',
  'Вход': 'Sign in',
  'Войти': 'Sign in',
  'Вход…': 'Signing in…',
  'Запомнить меня': 'Remember me',
  'Забыли пароль?': 'Forgot password?',
  'Нет аккаунта?': 'Don’t have an account?',
  'Зарегистрироваться': 'Sign up',
  'Регистрация': 'Create an account',
  'Регистрация…': 'Creating account…',
  'Имя': 'Name',
  'Пароль': 'Password',
  'Скрыть пароль': 'Hide password',
  'Показать пароль': 'Show password',
  'Повторите пароль': 'Confirm password',
  'Уже есть аккаунт?': 'Already have an account?',
  'Восстановление пароля': 'Reset your password',
  'Сброс пароля': 'Reset password',
  'Укажите email — мы отправим ссылку для сброса пароля.': 'Enter your email and we’ll send you a link to reset your password.',
  'Отправка…': 'Sending…',
  'Получить ссылку': 'Send reset link',
  'Вернуться ко входу': 'Back to sign in',
  'Новый пароль': 'New password',
  'Ссылка для сброса пароля недействительна или устарела.': 'This password reset link is invalid or has expired.',
  'Сейчас вы будете перенаправлены на страницу входа…': 'Taking you to the sign-in page…',
  'Запросить новую ссылку': 'Request a new link',
  'Сохранение…': 'Saving…',
  'Установить новый пароль': 'Set new password',
  'Подтверждение почты': 'Email verification',
  'Подтвердите почту': 'Verify your email',
  'Подтвердить почту': 'Verify email',
  'Подтверждение…': 'Verifying…',
  'Перейти ко входу': 'Go to sign in',
  'Нажмите кнопку, чтобы завершить регистрацию в «Напоминалках».': 'Select the button below to finish signing up for Napominalky.',
  'Теперь можно вернуться в мобильное приложение или войти на сайте.': 'You can now return to the mobile app or sign in here.',
  'Откройте письмо, подтвердите почту по ссылке, затем вернитесь и войдите.': 'Follow the link in your email, then return here to sign in.',
  'Проверьте папку «Спам». Ссылка действует 60 минут.': 'Check your spam folder. The link is valid for 60 minutes.',
  'Отправить письмо повторно': 'Resend verification email',
  'Неверный email или пароль.': 'Incorrect email or password.',
  'Ваш аккаунт отключён. Обратитесь к администратору.': 'Your account is disabled. Contact the administrator.',
  'Не удалось войти. Попробуйте позже.': 'Could not sign in. Please try again later.',
  'Не удалось зарегистрироваться. Попробуйте позже.': 'Could not create your account. Please try again later.',
  'Произошла ошибка. Попробуйте позже.': 'Something went wrong. Please try again later.',
  'Не удалось отправить запрос. Проверьте соединение с интернетом.': 'Could not send the request. Check your internet connection.',
  'Ссылка недействительна или устарела. Запросите новую.': 'This link is invalid or has expired. Request a new one.',
  'Не удалось сбросить пароль. Попробуйте позже.': 'Could not reset your password. Please try again later.',
  'Пароли не совпадают.': 'Passwords do not match.',
  'Ссылка недействительна. Запросите новое письмо на экране входа.': 'This link is invalid. Request a new email on the sign-in page.',
  'Не удалось отправить письмо. Попробуйте позже.': 'Could not send the email. Please try again later.',
  'Введите имя.': 'Enter your name.',
  'Имя не должно превышать 255 символов.': 'Your name must be at most 255 characters.',
  'Введите email.': 'Enter your email.',
  'Введите корректный email.': 'Enter a valid email address.',
  'Email не должен превышать 255 символов.': 'Your email must be at most 255 characters.',
  'Этот email уже зарегистрирован. Войдите или восстановите пароль.': 'This email is already registered. Sign in or reset your password.',
  'Введите пароль.': 'Enter your password.',
  'Пароль должен содержать не менее 8 символов.': 'Your password must be at least 8 characters long.',
  'Пароли не совпадают. Повторите пароль.': 'Passwords do not match. Confirm your password again.',
}

export type AuthMessage = keyof typeof messages

export function authTitle(title: string): string {
  return Object.hasOwn(messages, title) ? messages[title as AuthMessage] : title
}

export function useAuthLocale() {
  const route = inject(routeLocationKey, null)
  const english = () => route?.query.lang === 'en'
  const t = (message: AuthMessage) => english() ? messages[message] : message
  const link = (name: 'login' | 'register' | 'forgot-password') =>
    english() ? { name, query: { lang: 'en' } } : { name }
  const serverText = (message: string, fallback: string): string => {
    if (!english() || !/[а-яё]/i.test(message)) return message
    return Object.hasOwn(messages, message) ? messages[message as AuthMessage] : fallback
  }
  function validation(errors: Record<string, string[]>): Record<string, string[]> {
    const hints: Record<string, string> = {
      email: 'Enter a valid email address.', name: 'Check your name.',
      password: 'Check your password.', password_confirmation: 'Confirm your password.',
    }
    return Object.fromEntries(Object.entries(errors).map(([field, lines]) =>
      [field, lines.map(line => serverText(line, hints[field] ?? 'Check this field.'))]))
  }
  return { t, link, serverText, validation, english }
}
