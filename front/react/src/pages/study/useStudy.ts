import { useState, useRef, useEffect, useCallback } from 'react'
import { apiFetch, APIError } from '@/api/client'
import type { Study, Command, Send, Play } from './model'

const path = '/api/v1/study'
type Request = Command & { Key: string; Version: number; Revision: string }
async function request<T>(method: string, body?: Request, url = path) {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 15000)
  try {
    return await apiFetch<T>(method, url, body, controller.signal)
  } finally {
    window.clearTimeout(timeout)
  }
}
export function useStudy(review?: string, at: string | null = null) {
  const [state, setState] = useState<Study>()
  const [notice, setNotice] = useState('')
  const version = useRef(0),
    revision = useRef(''),
    chain = useRef(Promise.resolve())
  const pending = useRef<Request>(),
    unsynced = useRef<Play[]>([])
  const account = useRef(typeof localStorage === 'undefined' ? null : localStorage.getItem('token'))
  const target = useRef(path)
  target.current = review ? path + '?review=' + review + (at ? '&at=' + at : '') : path
  const inFlight = useRef<{ url: string; promise: Promise<Study | undefined> }>()
  const load = useCallback((fresh = false): Promise<Study | undefined> => {
    const url = target.current
    if (account.current !== localStorage.getItem('token')) return Promise.resolve(undefined)
    if (!fresh && inFlight.current?.url === url) return inFlight.current.promise
    const promise: Promise<Study | undefined> = request<Study>('GET', undefined, url)
      .then((view) => {
        if (inFlight.current?.promise !== promise || account.current !== localStorage.getItem('token')) return
        version.current = view.Version
        revision.current = view.Revision
        setState(view)
        return view
      })
      .finally(() => {
        if (inFlight.current?.promise === promise) inFlight.current = undefined
      })
    inFlight.current = { url, promise }
    return promise
  }, [])
  // A full view already includes every card. The automatic URL pin must
  // not fetch the same snapshot again. Never expose a partial view elsewhere.
  const ready =
    state && (state.ReviewWordID === undefined || (review && (!at || state.ReviewWordID === Number(at))))
  useEffect(() => {
    if (ready) {
      // Navigation can return to a still-valid card before another GET finishes.
      if (inFlight.current?.url !== target.current) inFlight.current = undefined
      return
    }
    let active = true
    load()
      .then((view) => {
        if (active && view && !pending.current) setNotice('')
      })
      .catch(() => {
        if (active) setNotice('暂时无法加载学习记录')
      })
    return () => {
      active = false
    }
  }, [load, ready, review, at])
  useEffect(() => {
    function changed() {
      if (account.current !== localStorage.getItem('token')) location.reload()
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])
  const send: Send = useCallback(
    (command: Command, refresh = true) => {
      const work = chain.current.then(async () => {
        if (account.current !== localStorage.getItem('token')) return
        if (pending.current && command.Op !== 'retry') {
          if (command.Plays) unsynced.current.push(...command.Plays)
          return
        }
        const payload = pending.current ?? {
          ...command,
          Plays: [...unsynced.current, ...(command.Plays || [])],
          Key: crypto.randomUUID(),
          Version: version.current,
          Revision: revision.current,
        }
        pending.current = payload
        unsynced.current = []
        try {
          version.current = await request<number>('POST', payload)
          // A focus page can unmount before a draft request settles. Publish the
          // acknowledged inputs to the shared shell so Today resumes without reload.
          if (!refresh && payload.Op === 'draft' && payload.Inputs?.length) {
            const inputs = payload.Inputs
            setState((prev) => {
              if (!prev) return prev
              const drafts = { ...prev.Drafts }
              for (const input of inputs) drafts[input.ID] = input
              return { ...prev, Drafts: drafts, Page: inputs[0].ID }
            })
          }
          const latest = refresh ? await load(true) : undefined
          pending.current = undefined
          setNotice('')
          return latest
        } catch (error) {
          if (error instanceof APIError && error.status === 409) {
            pending.current = undefined
            // Never convert a losing submission into an automatic retry. Keep heard
            // ranges for the next explicit action even if the draft lost its race.
            unsynced.current.push(...(payload.Plays || []))
            const input = payload.Inputs?.map((a) => a.Answer).join('、')
            setNotice(error.message + (input ? '。本机输入为「' + input + '」，请与已存结果比对。' : ''))
            await load(true).catch(() => setNotice('冲突后刷新失败，请重新载入'))
          } else setNotice('同步中断，保留当前输入。请重试。')
        }
      })
      chain.current = work.then(() => undefined)
      return work
    },
    [load],
  )
  async function retry() {
    if (!pending.current) {
      await load()
        .then(() => setNotice(''))
        .catch(() => setNotice('加载失败，请重试'))
      return
    }
    const buffered = unsynced.current
    const view = await send({ Op: 'retry' })
    if (buffered.length) {
      if (view) await send({ Op: 'audio', Plays: buffered })
      else unsynced.current.push(...buffered)
    }
  }
  return { state: ready ? state : undefined, send, notice, retry }
}
