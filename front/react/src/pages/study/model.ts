export type Input = {
  ID: string
  Answer: string
  Method?: string
  Checks?: boolean[]
  Reveal?: boolean
  Tiles?: string[]
  Final?: string
}
export type Attempt = Input & {
  Result: string
  Target: string
  Day: string
  Due: string
  Formal: boolean
  First: boolean
  Self: boolean
  Quiz: boolean
  Correct: boolean
  Early: boolean
  Learned: boolean
  Aids: string[]
  New: boolean
  Score: number
  Correction: string
  Draft: string
  Run: string
}
export type Item = {
  ID: string
  Exposed: boolean
  Title: string
  Q: string
  Body: string
  Answer: string
  Why: string
  Hint: string
  Target: string
  Cost: number
  Opts: string[]
  Checks: string[]
  Parts: string[]
  Tiles: string[]
  Script: string
  Scope: string
  Source: string
  Track: string
  NBook: number
  Pos: number
  N: number
  F: number
  Word: string
  Blind: boolean
  Sound: boolean
  Card: boolean
  Self: boolean
  Speak: boolean
  Shadow: boolean
  Dict: boolean
  Quiz: boolean
  Reading: boolean
  Observe: boolean
  Teach: boolean
}
export type Book = {
  Title: string
  Ch: string
  Level: string
  Art: string
  Aim: string
  Type: string
  TitleL: string
  Situation: string
  Mins: number
  Groups: number[]
  R: string[][]
  L: (string[] | null)[]
}
export type Mark = { Sentence: number; Read: boolean; Large: boolean; Ruby: boolean; Seconds: number }
export type Prefs = {
  Minutes: number
  Usual: number
  Goal: number
  On: string
  Quiet: boolean
  Theme: number
  Route: number
  Rest: boolean
  Prefer: string
}
export type Due = {
  Day: string
  Reason: string
  ID: string
  Weak: string
  ResolvedBy: string
  Stage: number
}
export type Study = {
  // Present only on the word-review snapshot. Zero indicates an empty queue.
  ReviewWordID?: number
  Practice?: Record<string,import('./library').Work>
  Unsubmitted?: boolean
  Paused?: { Run: string }
  LastRun: string
  Version: number
  Revision: string
  Day: string
  Current: string
  Page: string
  Mode: string
  Run: string
  Prefs: Prefs
  Items: Record<string, Item>
  Materials: Book[]
  Books: Mark[]
  Spans: Record<string, number[]>
  Cards: Record<string, Record<string, string>>
  Notes: Record<string, string>
  First: Record<string, Attempt>
  Last: Record<string, Attempt>
  History: Attempt[]
  Due: Record<string, Due>
  Drafts: Record<string, Input>
  Originals: Record<string, string>
  Heard: Record<string, boolean>
  Aids: Record<string, string[]>
  Seen: Record<string, string>
  Finished: Record<string, boolean>
  Plan: {
    List: string[]
    Held: Record<string, string>
    Next: Record<string, string>
    Return: boolean
    First: boolean
  }
  Queue: string[]
  Done: string[]
  Days: string[]
}
export type Play = { Track: string; Start: number; End: number; Rate: number; Complete: boolean }
export type Command = {
  Page?:string
  Op: string
  ID?: string
  Mode?: string
  Inputs?: Input[]
  Queue?: string[]
  Plays?: Play[]
  Text?: string
  Prefs?: Prefs
  Book?: number
  Mark?: Mark
}
export type Send = (command: Command, refresh?: boolean) => Promise<Study | undefined>
export const modules = ['阅读', '单词', '语法', '听力', '口语', '翻译', '写作']
export const forms = ['新词', '认义', '听辨', '拼读', '听写', '默写', '运用', '翻卡']
export const words = ['東口', '西口', '改札口']
export const routes = [
  [0, 1, 2, 3, 4, 5, 6],
  [0, 3, 6],
  [0, 1, 2, 5, 6],
]
export const groups = (quiet: boolean) => [
  ['invite', 'bag'],
  [
    'v00',
    'v01',
    'v02',
    'v10',
    ...(quiet ? [] : ['v21']),
    'v32',
    ...(quiet ? [] : ['v40']),
    'v52',
    'v60',
  ],
  ['observe', 'action', 'exist'],
  ['west', 'hour'],
  ['speak'],
  ['tell', 'build'],
  ['reply'],
]
export function summarize(rows: Partial<Attempt>[]) {
  const formal = rows.filter((a) => a.Formal)
  return {
    total: formal.length,
    independent: formal.filter((a) => a.Result === '独立').length,
    self: rows.filter((a) => a.Self).length,
    retries: rows.filter((a) => !a.First).length,
    early: rows.filter((a) => a.Early && a.First).length,
  }
}
export function span(track: string, spans: Study['Spans']): [string, number, number] {
  if (/^[lr]\d\d$/.test(track)) {
    const [start, len] = spans[String(Number(track[1]) * 3 + (track[0] === 'l' ? 1 : 0)) + track[2]]
    return ['media', start, len]
  }
  const n = Number(track.slice(-1))
  if (track.startsWith('testL')) {
    const [start, len] = spans[String(n * 3 + 2) + '0']
    return ['media', start, len]
  }
  if (track.startsWith('article') || track.startsWith('all')) {
    const listen = track.startsWith('all'),
      key = String(3 * n + (listen ? 1 : 0)),
      first = spans[key + '0'][0],
      last = spans[key + (listen ? 3 : n ? 5 : 9)]
    return ['media', first, last[0] + last[1] - first]
  }
  return [track, 0, 0]
}
export function date(day: string, offset: number) {
  return new Date(Date.parse(day) + offset * 86400000).toISOString().slice(0, 10)
}
export function when(day: string, today: string) {
  return day === today
    ? '今天'
    : day === date(today, 1)
      ? '明天'
      : day === date(today, -1)
        ? '昨天'
        : day
}

export function primary(running: boolean, legacyStarted: boolean, legacy: boolean, due: boolean) {
  if (running) return 'resume'
  if (legacyStarted) return 'legacy'
  if (due) return 'review'
  return legacy ? 'legacy' : 'new'
}
