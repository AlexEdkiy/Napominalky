<script setup lang="ts">
import { computed, onMounted, watch } from 'vue'
import { useAuthStore } from '@/stores/authStore'
import { useRoute, useRouter } from 'vue-router'
import { useLkToday } from '@/composables/useLkToday'
import { hasDeadlineToday } from '@/utils/lkToday'

import LkIcon from '@/components/lk/LkIcon.vue'
import LkTaskTableRow from '@/components/lk/tasks/LkTaskTableRow.vue'
import LkTasksRightRail from '@/components/lk/tasks/LkTasksRightRail.vue'
import { useLkForms } from '@/composables/useLkForms'
import { useLkTasksTable } from '@/composables/useLkTasksTable'
import { useLkWideDesktop } from '@/composables/useLkBreakpoint'
import type { LkTasksSortKey, LkTasksTab, LkTasksTypeFilter } from '@/composables/useLkTasksTable'
import type { UpdateShoppingListPayload, ShoppingList } from '@/types/shoppingList'

const TABS: { value: LkTasksTab; label: string }[] = [
  { value: 'all', label: 'Все' },
  { value: 'active', label: 'Активные' },
  { value: 'completed', label: 'Выполненные' },
]

/** Второе измерение фильтра тулбара — тип списка; комбинируется со статус-вкладками по AND. */
const TYPE_FILTERS: { value: LkTasksTypeFilter; label: string }[] = [
  { value: 'all', label: 'Все' },
  { value: 'goods', label: 'Покупки' },
  { value: 'tasks', label: 'Задачи' },
]

const COLUMNS: { key: LkTasksSortKey; label: string }[] = [
  { key: 'title', label: 'Задача' },
  { key: 'status', label: 'Статус' },
  { key: 'tags', label: 'Теги' },
  { key: 'date', label: 'Дата' },
  { key: 'reminder', label: 'Напоминание' },
]

const auth = useAuthStore()
const columns = computed(() => COLUMNS.filter(column => column.key !== 'status' || auth.showTaskStatuses))
const { isWideDesktop } = useLkWideDesktop()
const { openTaskForm, tasksVersion, notifyTaskSaved } = useLkForms()
const route = useRoute()
const router = useRouter()
const today = useLkToday()
const todayOnly = computed(() => route.query.deadline === 'today')
const {
  lists,
  visibleLists,
  isLoading,
  isLoadingDates,
  error,
  hasMore,
  tab,
  typeFilter,
  sortKey,
  sortAsc,
  derivedFor,
  toggleSort,
  reload,
  loadNextPage,
  toggleCompleted,
  updateFields,
  isSaving,
} = useLkTasksTable(todayOnly)
watch(() => auth.showTaskStatuses, (visible) => {
  if (!visible && sortKey.value === 'status') sortKey.value = null
})
const displayedLists = computed(() => todayOnly.value
  ? visibleLists.value.filter((list) => hasDeadlineToday(list, derivedFor(list.uuid), today.value))
  : visibleLists.value)

watch(() => route.query, () => {
  if (todayOnly.value) {
    tab.value = 'active'
    typeFilter.value = route.query.type === 'goods' || route.query.type === 'tasks' ? route.query.type : 'all'
  }
}, { immediate: true })
watch(todayOnly, () => void reload())

function clearToday(): void {
  const { deadline: _deadline, type: _type, ...query } = route.query
  tab.value = 'all'
  typeFilter.value = 'all'
  void router.push({ query })
}
function selectTab(value: LkTasksTab): void {
  if (todayOnly.value && value !== 'active') clearToday()
  tab.value = value
}
function selectType(value: LkTasksTypeFilter): void {
  typeFilter.value = value
  if (todayOnly.value) void router.push({ query: { ...route.query, type: value } })
}
async function saveFields(list: ShoppingList, patch: UpdateShoppingListPayload): Promise<void> {
  await updateFields(list, patch)
  notifyTaskSaved()
}

function handleOpen(list: ShoppingList): void {
  openTaskForm(list)
}

async function handleToggleCompleted(list: ShoppingList): Promise<void> {
  if (await toggleCompleted(list)) notifyTaskSaved()
}

// Модалка «Задача/список» рендерится в `LkLayout`, а не здесь — при
// успешном создании/изменении/удалении (см. `notifyTaskSaved`)
// перезагружаем таблицу.
watch(tasksVersion, () => void reload())

onMounted(() => reload())
</script>

<template>
  <section class="tasks-view">
    <div class="tasks-view__layout">
      <div class="tasks-view__main">
        <div class="tasks-view__toolbar">
          <div class="tasks-view__filters">
            <div class="tasks-view__tabs" role="tablist" aria-label="Фильтр задач">
              <button
                v-for="tabOption in TABS"
                :key="tabOption.value"
                type="button"
                role="tab"
                class="tasks-view__tab"
                :class="{ 'tasks-view__tab--active': tab === tabOption.value }"
                :aria-selected="tab === tabOption.value"
                @click="selectTab(tabOption.value)"
              >
                {{ tabOption.label }}
              </button>
            </div>

            <div class="tasks-view__tabs" role="group" aria-label="Фильтр по типу">
              <button
                v-for="typeOption in TYPE_FILTERS"
                :key="typeOption.value"
                type="button"
                class="tasks-view__type-tab"
                :class="{ 'tasks-view__type-tab--active': typeFilter === typeOption.value }"
                :aria-pressed="typeFilter === typeOption.value"
                @click="selectType(typeOption.value)"
              >
                {{ typeOption.label }}
              </button>
            </div>
          </div>

          <button type="button" class="tasks-view__create-btn" @click="openTaskForm()">
            <LkIcon name="plus" :size="16" />
            Новая задача
          </button>
        </div>

        <div v-if="todayOnly" class="tasks-view__today" role="status">
          <span><LkIcon name="alarm" :size="18" /> Дедлайн сегодня · невыполненные</span>
          <button type="button" @click="clearToday">Показать все списки</button>
        </div>

        <p v-if="(isLoading && lists.length === 0) || (todayOnly && (isLoading || isLoadingDates))" class="tasks-view__state" aria-live="polite">Загрузка…</p>
        <p v-else-if="error" class="tasks-view__state tasks-view__state--error" role="alert">
          {{ error }} <button type="button" class="tasks-view__retry" @click="reload">Повторить</button>
        </p>

        <div v-else class="tasks-view__card">
          <table class="tasks-view__table">
            <!--
              Фиксированная раскладка (table-layout: fixed + colgroup): ширины
              колонок не зависят от контента, поэтому фоновая подгрузка
              производных дат («—» → «17 августа», «⏰ 14:00») не вызывает
              горизонтальный сдвиг (layout shift). ЗАДАЧА — гибкая (остаток),
              ТЕГИ/ДАТА/НАПОМИНАНИЕ — фиксированные, см. .tasks-view__col--*.
            -->
            <colgroup>
              <col
                v-for="column in columns"
                :key="column.key"
                :class="`tasks-view__col--${column.key}`"
              />
            </colgroup>
            <thead>
              <tr>
                <th v-for="column in columns" :key="column.key" class="tasks-view__th" scope="col">
                  <button
                    type="button"
                    class="tasks-view__sort"
                    :class="{ 'tasks-view__sort--active': sortKey === column.key }"
                    @click="toggleSort(column.key)"
                  >
                    {{ column.label }}
                    <span class="tasks-view__sort-arrow" aria-hidden="true">
                      {{ sortKey === column.key && !sortAsc ? '↓' : '↑' }}
                    </span>
                  </button>
                </th>
              </tr>
            </thead>

            <tbody>
              <tr v-if="displayedLists.length === 0">
                <td class="tasks-view__empty-cell" :colspan="columns.length">
                  <template v-if="todayOnly">Невыполненных списков с дедлайном на сегодня нет.</template>
                  <template v-else-if="lists.length === 0">
                    Пока нет задач.
                    <button type="button" class="tasks-view__empty-cta" @click="openTaskForm()">
                      Создать первую задачу
                    </button>
                  </template>
                  <template v-else>На этой вкладке пусто.</template>
                </td>
              </tr>

              <LkTaskTableRow
                v-for="list in displayedLists"
                :key="list.uuid"
                :list="list"
                :show-statuses="auth.showTaskStatuses"
                :derived="derivedFor(list.uuid) ?? null"
                @open="handleOpen"
                @toggle-completed="handleToggleCompleted"
                :busy="isSaving(list.uuid)"
                :save-fields="saveFields"
              />

              <tr class="tasks-view__add-row" @click="openTaskForm()">
                <td :colspan="columns.length">
                  <span class="tasks-view__add">
                    <LkIcon name="plus" :size="15" />
                    Добавить задачу
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <button v-if="hasMore && !error" type="button" class="tasks-view__load-more" @click="loadNextPage">
          Загрузить ещё
        </button>
      </div>

      <LkTasksRightRail v-if="isWideDesktop" class="tasks-view__rail" />
    </div>
  </section>
</template>

<style scoped>
.tasks-view__today {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.75rem;
  margin-bottom: 1rem;
  padding: 0.75rem 1rem;
  background: #fff;
  border-radius: 12px;
  color: #9e2329;
}
.tasks-view__today span { display: flex; align-items: center; gap: 0.5rem; }
.tasks-view__today button, .tasks-view__retry {
  border: none;
  border-radius: 8px;
  padding: 0.5rem 0.75rem;
  color: #fff;
  background: #17897a;
  cursor: pointer;
}

.tasks-view {
  max-width: 1240px;
  margin: 0 auto;
}

.tasks-view__layout {
  display: flex;
  align-items: flex-start;
  gap: 1.25rem;
}

.tasks-view__main {
  flex: 1;
  min-width: 0;
}

.tasks-view__toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 1rem;
}

.tasks-view__filters {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  min-width: 0;
}

.tasks-view__tabs {
  display: flex;
  gap: 6px;
  background: #fff;
  border-radius: 12px;
  padding: 4px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.05);
}

.tasks-view__tab,
.tasks-view__type-tab {
  height: 34px;
  padding: 0 14px;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: #5a625e;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}

.tasks-view__tab--active,
.tasks-view__type-tab--active {
  background: #1f2622;
  color: #fff;
}

.tasks-view__create-btn {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 0.4rem;
  height: 42px;
  padding: 0 16px;
  border: none;
  border-radius: 12px;
  background: #17897a;
  color: #fff;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  box-shadow: 0 8px 20px rgba(23, 137, 122, 0.35);
}

.tasks-view__create-btn:hover {
  background: #136f63;
}

.tasks-view__state {
  padding: 2rem 0;
  color: #6b716e;
}

.tasks-view__state--error {
  color: #cf5b4a;
}

.tasks-view__card {
  background: #fff;
  border-radius: 18px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.05);
  overflow-x: auto;
}

.tasks-view__table {
  width: 100%;
  border-collapse: collapse;
  min-width: 760px;
  /* Ширины колонок задаёт colgroup, а не контент — фоновая подгрузка
     дат/напоминаний не меняет геометрию таблицы (нет layout shift). */
  table-layout: fixed;
}

/* Колонка ЗАДАЧА без ширины — занимает остаток; заголовок внутри ellipsis'ится. */
.tasks-view__col--status {
  width: 130px;
}

.tasks-view__col--tags {
  width: 140px;
}

.tasks-view__col--date {
  width: 130px;
}

.tasks-view__col--reminder {
  width: 150px;
}

.tasks-view__th {
  text-align: left;
  padding: 12px 16px 8px;
}

.tasks-view__sort {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: none;
  background: none;
  padding: 0;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #9aa39f;
  cursor: pointer;
}

.tasks-view__sort--active {
  color: #17897a;
}

.tasks-view__sort-arrow {
  opacity: 0.35;
}

.tasks-view__sort--active .tasks-view__sort-arrow {
  opacity: 1;
}

.tasks-view__empty-cell {
  padding: 2rem 16px;
  color: #6b716e;
  border-top: 1px solid #eef1f0;
}

.tasks-view__empty-cta {
  margin-left: 0.5rem;
  padding: 0.4rem 0.8rem;
  border-radius: 10px;
  border: none;
  background: #17897a;
  color: #fff;
  font-weight: 700;
  cursor: pointer;
}

.tasks-view__add-row {
  cursor: pointer;
}

.tasks-view__add-row td {
  padding: 12px 16px;
  border-top: 1px dashed #d9dedb;
}

.tasks-view__add {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: #8a938f;
  font-weight: 700;
  font-size: 13.5px;
}

.tasks-view__add-row:hover .tasks-view__add {
  color: #17897a;
}

.tasks-view__load-more {
  display: block;
  margin: 1.25rem auto 0;
  padding: 0.5rem 1.25rem;
  border-radius: 10px;
  border: none;
  background: #fff;
  color: #17897a;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.05);
}

.tasks-view__rail {
  position: sticky;
  top: 0;
}

@media (max-width: 900px) {
  .tasks-view__toolbar {
    flex-direction: column;
    align-items: stretch;
  }

  .tasks-view__filters {
    flex-direction: column;
    align-items: stretch;
  }

  .tasks-view__tabs {
    justify-content: stretch;
  }

  .tasks-view__tab,
  .tasks-view__type-tab {
    flex: 1;
  }
}
</style>
