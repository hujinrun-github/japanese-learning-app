import {useInterfaceText} from '@/i18n/interfaceText'
import { useEffect, useRef, useState } from 'react'
import { span, type Study, type Send } from './model'

type Props = { s: Study; send: Send; track: string; loop?: boolean; echo?: boolean; label?: string }
function silence() {
  window.dispatchEvent(new Event('study-stop'))
}
export function Player({ s, send, track, loop, echo, label }: Props) {
  const ui = useInterfaceText()

  const [rate, setRate] = useState(1),
    [status, setStatus] = useState(''),
    [busy, setBusy] = useState(false)
  const active = useRef(0),
    stop = useRef(() => {})
  useEffect(() => {
    const halt = () => {
      active.current++
      stop.current()
      setBusy(false)
    }
    const hide = () => {
      if (document.hidden) halt()
    }
    window.addEventListener('study-stop', halt)
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', halt)
    setStatus('')
    return () => {
      halt()
      window.removeEventListener('study-stop', halt)
      window.removeEventListener('pagehide', halt)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [track])
  async function play(times: number) {
    silence()
    const epoch = ++active.current
    setBusy(true)
    setStatus('准备播放…')
    let ctx: AudioContext | undefined
    try {
      const [asset, start, length] = span(track, s.Spans)
      const audio = (ctx = new AudioContext())
      stop.current = () => {
        void audio.close()
      }
      await audio.resume()
      const response = await fetch('/study/' + asset + '.m4a')
      if (epoch !== active.current) return
      if (!response.ok) throw Error('音频不可用')
      const buffer = await audio.decodeAudioData(await response.arrayBuffer())
      if (epoch !== active.current) return
      const duration = length || Math.round(buffer.duration * 1000)
      if (start + duration > buffer.duration * 1000 + 40) throw Error('音频不完整')
      for (let i = 0; i < times; i++) {
        if (epoch !== active.current) return
        setStatus(times > 1 ? '播放 ' + (i + 1) + ' / ' + times : '播放中')
        const source = audio.createBufferSource()
        source.buffer = buffer
        source.playbackRate.value = rate
        source.connect(audio.destination)
        const begin = audio.currentTime
        let reported = 0
        const report = (complete: boolean) => {
          const end = complete
            ? duration
            : Math.min(duration, Math.floor((audio.currentTime - begin) * 1000 * rate))
          if (end <= reported) return
          void send(
            {
              Op: 'audio',
              Plays: [{ Track: track, Start: reported, End: end, Rate: rate, Complete: complete }],
            },
            complete,
          )
          reported = end
        }
        const ended = new Promise<void>((done) => {
          source.onended = () => done()
        })
        source.start(0, start / 1000, duration / 1000)
        const timer = window.setInterval(() => {
          if (rate < 1 && epoch === active.current) report(false)
        }, 500)
        stop.current = () => {
          stop.current = () => {}
          clearInterval(timer)
          report(false)
          source.stop()
          void audio.close()
          setStatus('已停止')
        }
        await ended
        clearInterval(timer)
        if (epoch !== active.current) return
        report(true)
        stop.current = () => {
          void audio.close()
          setStatus('已停止')
        }
        if (echo && i === 0) {
          setStatus('轮到你说')
          await new Promise((resolve) => setTimeout(resolve, duration + 400))
        }
      }
      if (epoch === active.current) {
        stop.current = () => {}
        setBusy(false)
        setStatus(rate === 1 ? '已听完' : '已慢听 · 辅助')
        await audio.close()
      }
    } catch {
      if (epoch === active.current) {
        setStatus('播放失败，可重试或用文字继续')
        setBusy(false)
        stop.current = () => {}
      }
      if (ctx && ctx.state !== 'closed') void ctx.close()
    }
  }
  return (
    <div className="media">
      <button className="main" onClick={() => (busy ? silence() : void play(echo ? 2 : 1))}>
        {busy ? ui('停止') : label || ui('播放')}
      </button>
      <button
        aria-pressed={rate === 0.8}
        onClick={() => {
          if (busy) silence()
          setRate(rate === 1 ? 0.8 : 1)
        }}
      >
        {rate === 1 ? ui('原速 · 切至 0.8 倍') : ui('0.8 倍 · 恢复原速')}
      </button>
      {loop && <button onClick={() => void play(3)}>{ui('循环 3 次')}</button>}
      <span role="status">{status}</span>
    </div>
  )
}
export function Recorder({ limit }: { limit: number }) {
  const ui = useInterfaceText()

  const [status, setStatus] = useState(''),
    [url, setURL] = useState(''),
    [busy, setBusy] = useState(false)
  const epoch = useRef(0),
    rec = useRef<MediaRecorder>(),
    audio = useRef<HTMLAudioElement>(null),
    src = useRef(''),
    timer = useRef(0)
  function stop() {
    clearTimeout(timer.current)
    if (rec.current?.state === 'recording') rec.current.stop()
    rec.current?.stream.getTracks().forEach((t) => t.stop())
    setBusy(false)
  }
  function clear() {
    epoch.current++
    stop()
    audio.current?.pause()
    URL.revokeObjectURL(src.current)
    src.current = ''
    setURL('')
    setStatus('')
  }
  useEffect(() => {
    function hide() {
      if (document.hidden) clear()
    }
    function pause() {
      audio.current?.pause()
      stop()
    }
    window.addEventListener('study-stop', pause)
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', clear)
    return () => {
      clear()
      window.removeEventListener('study-stop', pause)
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', clear)
    }
  }, [])
  async function start() {
    silence()
    clear()
    const version = epoch.current
    let stream: MediaStream | undefined
    try {
      setStatus('等待麦克风许可')
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (version !== epoch.current) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      const chunks: Blob[] = []
      const r = (rec.current = new MediaRecorder(stream))
      r.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data)
      }
      r.onstop = () => {
        if (epoch.current === version && chunks.length) {
          src.current = URL.createObjectURL(new Blob(chunks, { type: r.mimeType }))
          setURL(src.current)
          setStatus('仅在本机回放')
        }
      }
      r.start()
      timer.current = window.setTimeout(stop, limit * 1000)
      setBusy(true)
      setStatus('录音中')
    } catch {
      stream?.getTracks().forEach((t) => t.stop())
      if (version === epoch.current) setStatus('麦克风不可用，可口头练习后自评')
    }
  }
  return (
    <div className="media">
      <button onClick={busy ? stop : start}>
        {busy ? ui('停止录音') : '本机录音 · 最长 ' + limit + ' 秒'}
      </button>
      {url && (
        <>
          <audio ref={audio} src={url} />
          <button
            onClick={() => {
              silence()
              void audio.current?.play()
            }}
          >
            {ui('回放')}
          </button>
          <button onClick={clear}>{ui('删除')}</button>
        </>
      )}
      <span role="status">{status}</span>
    </div>
  )
}
