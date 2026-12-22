import { useInterfaceText } from '@/i18n/interfaceText'
import { mediaAvailability } from '../listening/mediaAvailability'
import { grammarIntent } from '../grammar/intent'
import { homeEnabled } from './entry'
import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { apiFetch } from '@/api/client'
import { useDailyReading, rankUnread } from '@/components/studyplan/dailyReading'
import { TodayStudyCard } from '@/components/studyplan/TodayStudyCard'
import { useTodayStudyPlan } from '@/components/studyplan/useTodayStudyPlan'
import { practiceTaskLink, practiceTaskProgress, dailyItemPath } from '../studyplan/practiceTask'
import type {
  DailyPlan,
  GrammarPointWithStatus,
  WordCard,
  WritingTopic,
  TranslationSentence,
} from '@/types/api'
import type { ListeningCatalog } from '@/types/listening'
import type { SpeakingMaterial } from '@/types/api'
import type { Props } from './Studio'
import { chooseTask, pending, workLabel, withBack, type Task } from './library'
import { title } from './Plan'

export function TodayDesk({ s, send, go }: Props) {
  const ui = useInterfaceText()

  const { t } = useTranslation(),
    p = s.Prefs
  const scheduled = useTodayStudyPlan(),
    reading = useDailyReading(),
    level = reading.level
  const [data, setData] = useState<{ daily: DailyPlan; tasks: Task[]; audioUnavailable: Set<string> }>()
  const [error, setError] = useState(false),
    [retry, setRetry] = useState(0)
  const plan = scheduled.plan
  const set = (patch: Partial<typeof p>) => send({ Op: 'prefs', Prefs: { ...p, ...patch } })
  const works = Object.values(s.Practice || {}).sort((a, b) => b.Changed - a.Changed)
  useEffect(() => {
    if (!plan || reading.status !== 'ready') return
    const c = new AbortController(),
      get = <T,>(path: string) => apiFetch<T>('GET', '/api/v1/' + path, undefined, c.signal)
    setError(false)
    setData(undefined)
    async function load() {
      const daily = await get<DailyPlan>('daily-plan')
      const audioUnavailable = new Set<string>()
      const activeAudio = works.filter(
        (w) => /^(listening|shadowing):/.test(w.ID) && (pending(w) || (!!w.Due && w.Due <= s.Day)),
      )
      if (activeAudio.length) {
        const library = await get<ListeningCatalog>('listening/materials')
        await Promise.all(
          activeAudio.map(async (w) => {
            const record = library.materials?.find((x) => String(x.id) === w.ID.split(':')[1])
            if (
              !record ||
              (await mediaAvailability(record.audio_url || record.video_url, c.signal)) !== 'ready'
            )
              audioUnavailable.add(w.ID)
          }),
        )
      }
      const scheduledTasks = plan!.slots.flatMap((slot) =>
        slot.tasks
          .filter((task) => !task.completed)
          .map((task) => ({
            link: practiceTaskLink(task, slot.id),
            due: practiceTaskProgress(task)?.due_remaining,
            title: task.title,
            slot: slot.id,
            task: task.id,
            resume: !!practiceTaskProgress(task)?.completed,
          })),
      )
      const base =
        plan!.reason === 'study_day'
          ? scheduledTasks
          : (daily.items || [])
              .filter((i) => i.completed < i.goal)
              .map((i) => ({
                link: dailyItemPath(i),
                due: i.key === 'word' ? i.due_count : undefined,
                title: t('home.modules.' + i.key),
                resume: i.status === 'in_progress',
              }))
      const tasks: Task[] = []
      for (const b of base) {
        const u = new URL(b.link, location.origin),
          key = u.pathname,
          lv = u.searchParams.get('level') || level
        const task: Task = { ...b, count: 1, reason: t('coast.scheduled') + ' · ' + b.title }
        if (key === '/words/review') {
          const queue = u.searchParams.get('queue') === 'new' ? 'new' : 'review'
          if (queue === 'review' && b.due !== undefined) {
            if (!b.due) continue
          } else {
            const entries = await get<WordCard[]>('words/queue?level=' + lv + '&queue=' + queue + '&limit=1&view=cards')
            if (!entries?.length) continue
          }
        } else if (key === '/lesson') {
          const pick = rankUnread(reading.unread, p.Minutes).find(
            (l) => !works.some((w) => w.Read && w.ID.startsWith('lesson:' + l.id + ':')),
          )
          if (!pick || lv !== level) continue
          task.link = '/lesson/' + pick.id + u.search
          task.title = pick.title
        } else if (key === '/grammar') {
          const points = await get<GrammarPointWithStatus[]>('grammar?level=' + lv)
          const point = points?.find(
            (x) =>
              x.user_status !== 'mastered' &&
              x.quiz_questions?.length &&
              !works.some((w) => w.Step === 'done' && w.ID.startsWith('grammar:' + x.id + ':')),
          )
          if (!point) continue
          u.searchParams.set('quiz', '1')
          task.link = '/grammar/' + point.id + u.search
          task.title = ui(grammarIntent(point))
        } else if (key === '/writing') {
          const topic = (await get<WritingTopic[]>('writing/topics'))?.find(
            (x) => !x.practiced && x.jlpt_level === lv,
          )
          if (!topic) continue
          u.searchParams.set('topic_id', topic.id)
          task.link = '/writing/practice' + u.search
          task.title = topic.title
        } else if (key === '/speaking') {
          const m = (await get<SpeakingMaterial[]>('speaking/materials?level=' + lv))?.find(
            (m) => !works.some((w) => w.Step === 'done' && w.ID === 'speaking:' + m.id + ':voice'),
          )
          if (!m) continue
          u.searchParams.set('material_id', String(m.id))
          task.link = '/speaking' + u.search
          task.title = m.title
          task.sound = true
        } else if (key === '/translation') {
          const first = (await get<TranslationSentence[]>('translation/queue'))?.[0]
          if (!first) continue
          u.searchParams.set('mode', 'daily')
          u.searchParams.set('sentence_id', String(first.id))
          task.link = '/translation/practice' + u.search
        } else if (key.startsWith('/listening')) {
          const list = await get<ListeningCatalog>('listening/materials?level=' + lv)
          let lesson
          for (const option of list.materials || []) {
            if (!option.training_ready || (key.split('/')[2] && String(option.id) !== key.split('/')[2]))
              continue
            if ((await mediaAvailability(option.audio_url || option.video_url, c.signal)) === 'ready') {
              lesson = option
              break
            }
          }
          if (!lesson) continue
          task.link = '/listening/' + lesson.id + u.search
          task.title = lesson.title
          task.sound = true
        } else continue
        tasks.push(task)
      }
      const fresh = await get<WordCard[]>('words/queue?level=' + level + '&queue=new&limit=1&view=cards')
      if (fresh?.length && !daily.completed)
        tasks.push({
          title: level + ' · ' + t('coast.learn'),
          link: '/words/review?level=' + level + '&queue=new&form=0',
          count: 1,
          reason: t('coast.newWord'),
        })
      if (!c.signal.aborted) setData({ daily, tasks, audioUnavailable })
    }
    void load().catch(() => {
      if (!c.signal.aborted) setError(true)
    })
    return () => c.abort()
  }, [plan, level, reading.status, retry, p.Minutes, t])
  const active = works
    .filter((w) => pending(w) || (!!w.Due && w.Due <= s.Day))
    .map((w) => ({
      link: w.Path,
      count: data?.audioUnavailable.has(w.ID) ? 0 : 1,
      title: workLabel(w, ui),
      resume: pending(w),
      sound: /^(speaking|listening|shadowing):|^word:\d+:[24]$/.test(w.ID),
      reason: pending(w) ? t('coast.continue') : t('coast.dueNow'),
    }))
  const id = s.Current || (s.Drafts?.[s.Page]?.Answer && !s.First[s.Page] ? s.Page : '')
  const queue = (s.Plan.List || []).filter((k) => k !== 'intro')
  const recommended = id || (homeEnabled && queue[0])
  const days = new Set([...(s.Days || []), ...(s.History || []).map((a) => a.Day)])
  const monday = new Date(s.Day + 'T00:00:00Z')
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7))
  const week = Array.from({ length: 7 }, (_, i) =>
    new Date(monday.valueOf() + i * 86400000).toISOString().slice(0, 10),
  )
  const list: Task[] = [
    ...(recommended
      ? [
          {
            link: '/study?view=item&id=' + recommended,
            title: title(s, recommended),
            count: 1,
            resume: !!id,
            sound: s.Items[recommended]?.Sound,
            reason: id ? t('coast.round') : t('coast.reviewNow'),
          },
        ]
      : []),
    ...active,
    ...((p.Quiet && active.some((t) => t.sound)) || Object.keys(s.Plan.Held).length > 0 || s.Plan.Return
      ? []
      : data?.tasks || []),
  ]
  const task = chooseTask(list, p.Quiet),
    rest = p.Rest || plan?.rest_day
  const failed = error || scheduled.error || reading.status === 'error'
  const primary = plan?.slots.flatMap((slot) =>
    slot.tasks
      .filter((i) => slot.id === task?.slot && i.id === task?.task)
      .map((task) => ({ task, slotID: slot.id, slotTitle: slot.title })),
  )[0]
  return (
    <div className="today-desk">
      <div className="coast-line">
        <h1>{t('coast.today')}</h1>
        <Link to="/study-plan">{t('nav.studyPlan')}</Link>
      </div>
      <section className="coast-hero">
        <div>
          <small>
            {s.Plan.First ? t('coast.first') + ' · ' : s.Plan.Return ? t('coast.again') + ' · ' : ''}
            {s.Day}　·　{level}　·　{p.Minutes} {t('coast.min')}
          </small>
          {failed ? (
            <div role="alert">
              {t('coast.out')}
              <button
                onClick={() => {
                  scheduled.reload()
                  reading.retry()
                  setRetry(retry + 1)
                }}
              >
                {t('coast.reload')}
              </button>
            </div>
          ) : !data ? (
            <p role="status">{t('coast.wait')}</p>
          ) : rest ? (
            <>
              <h2>{t('coast.rest')}</h2>
              <p>{t('coast.held')}</p>
            </>
          ) : task ? (
            <>
              <h2>{task.title}</h2>
              <p>{task.reason}</p>
              {recommended && !id && task.link.startsWith('/study?') ? (
                <button
                  data-practice={recommended}
                  className="main"
                  onClick={async () => {
                    const next = await send({ Op: 'start', Mode: 'today', Queue: queue })
                    if (next?.Current) go('item', next.Current)
                  }}
                >
                  {t('coast.start')}
                </button>
              ) : (
                <Link className="main" to={withBack(task.link, '/')}>
                  {task.resume ? t('coast.resume') : t('coast.start')}
                </Link>
              )}
            </>
          ) : (
            <>
              <h2>{t('coast.complete')}</h2>
              <p>{Object.values(s.Plan.Held)[0] || t('coast.none')}</p>
              <Link to="/study?view=solo">{t('coast.pick')}</Link>
            </>
          )}
        </div>
        <img src="/study/coast.svg" alt={ui('海岸电车')} />
      </section>
      <div className="coast-columns">
        <section>
          <h3>{t('coast.when')}</h3>
          <div className="row">
            {[3, 8, 15].map((n) => (
              <button key={n} aria-pressed={p.Minutes === n} onClick={() => set({ Minutes: n })}>
                {n} {t('coast.min')}
              </button>
            ))}
          </div>
          <div className="row">
            <button aria-pressed={p.Quiet} onClick={() => set({ Quiet: !p.Quiet })}>
              {p.Quiet ? t('coast.sound') : t('coast.quiet')}
            </button>
            <button onClick={() => set({ Rest: !p.Rest })}>
              {p.Rest ? t('coast.undo') : t('coast.skip')}
            </button>
          </div>
        </section>
        <section>
          <h3>
            {t('coast.practiced')} {week.filter((d) => days.has(d)).length} / {p.Goal} {t('coast.days')}
          </h3>
          <div className="week">
            {week.map((d, i) => (
              <span
                key={d}
                title={d}
                className={(days.has(d) ? 'attended ' : '') + (d === s.Day ? 'current' : '')}
              >
                {t('coast.week')[i]}
              </span>
            ))}
          </div>
          <p>
            {t('coast.ready')} {active.length} {t('coast.unit')}　·　{level} {t('coast.article')}{' '}
            {reading.total} {t('coast.articles')}
          </p>
        </section>
      </div>
      {!!data?.audioUnavailable.size && (
        <p role="status">
          {ui('本篇缺少音频。')} <Link to="/study?view=review">{t('coast.review')}</Link>
        </p>
      )}
      {p.Quiet && <p>{t('coast.later')}</p>}
      {s.Current && (
        <button
          onClick={async () => {
            if (await send({ Op: 'end' })) go('summary')
          }}
        >
          {t('coast.stop')}
        </button>
      )}
      <div className="coast-columns">
        <section>
          <h2>{t('coast.goal')}</h2>
          {data?.daily.items
            ?.filter((i) => i.goal > 0)
            .map((i) => (
              <div className="line" key={i.key}>
                <span>{t('home.modules.' + i.key)}</span>
                <span>
                  {i.completed} / {i.goal}
                  {i.key === 'word' && ' · ' + t('coast.due') + ' ' + i.due_count}
                </span>
              </div>
            ))}
          <Link to={'/lesson?level=' + level}>
            {level} {t('coast.article')} · {reading.total} {t('coast.articles')}
          </Link>
        </section>
        <TodayStudyCard
          hideEmptyReview
          {...scheduled}
          reading={reading}
          primaryTask={primary}
          onToggle={scheduled.toggle}
          onRetry={scheduled.reload}
        />
      </div>
      <details>
        <summary>{t('coast.prefs')}</summary>
        {(['Goal', 'Usual', 'Prefer'] as const).map((k, i) => (
          <div key={k} className="row">
            {[t('coast.weekly'), t('coast.usual'), t('coast.prefer')][i]}
            {[
              [2, 4, 6],
              [3, 8, 15],
              ['均衡', '听说', '读写'],
            ][i].map((n) => (
              <button key={n} aria-pressed={(p[k] || '均衡') === n} onClick={() => set({ [k]: n })}>
                {typeof n === 'string'
                  ? t(
                      'coast.' +
                        ({ 均衡: 'balance', 听说: 'aural', 读写: 'written' } as Record<string, string>)[n],
                    )
                  : n}
              </button>
            ))}
          </div>
        ))}
      </details>
    </div>
  )
}
