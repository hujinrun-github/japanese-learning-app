import type { JLPTLevel, LessonSummary } from '@/types/api'

export const CATALOG_SIZE = 20
export const CATALOG_LEVELS = ['', 'N5', 'N4', 'N3', 'N2', 'N1'] as const satisfies readonly (JLPTLevel | '')[]

export const CATALOG_STATUSES = ['', 'completed', 'incomplete'] as const

export interface CatalogFilters {
  level: (typeof CATALOG_LEVELS)[number]
  status: (typeof CATALOG_STATUSES)[number]
  q: string
  page: number
}

export interface LessonCatalogPage {
  items: Pick<LessonSummary, 'id' | 'title' | 'jlpt_level' | 'tags' | 'char_count'>[]
  total: number
  page: number
  size: number
}

export function getCatalogFilters(params: URLSearchParams): CatalogFilters {
  const level = CATALOG_LEVELS.find((candidate) => candidate === params.get('level')) ?? ''
  const status = CATALOG_STATUSES.find((candidate) => candidate === params.get('status')) ?? ''
  const rawPage = params.get('page') ?? ''
  const page = Number(rawPage)
  return {
    level,
    status,
    q: params.get('q')?.trim() ?? '',
    page: /^\d+$/.test(rawPage) && page >= 1 && page <= 2_147_483_647 ? page : 1,
  }
}

export function catalogParams({ level, status, q, page }: CatalogFilters): URLSearchParams {
  const params = new URLSearchParams()
  if (level) params.set('level', level)
  if (status) params.set('status', status)
  if (q) params.set('q', q)
  if (page > 1) params.set('page', String(page))
  return params
}

function lessonReadPrefix(userId: number): string {
  return `lesson_read_${userId}_`
}

export function lessonReadKey(userId: number, lessonId: number): string {
  return `${lessonReadPrefix(userId)}${lessonId}`
}

export function getCompletedLessonIDs(storage: Pick<Storage, 'length' | 'key' | 'getItem'>, userId: number): number[] {
  const prefix = lessonReadPrefix(userId)
  const ids: number[] = []
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index)
    if (!key?.startsWith(prefix) || storage.getItem(key) !== '1') continue
    const suffix = key.slice(prefix.length)
    const id = Number(suffix)
    if (/^[1-9]\d*$/.test(suffix) && Number.isSafeInteger(id)) ids.push(id)
  }
  return ids
}
