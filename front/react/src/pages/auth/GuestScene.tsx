import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import styles from './GuestScene.module.css'

// Public, authored dialogue. The guest experience has no learner API dependency.
const clerk = [
  { text: 'レジ袋', kana: 'れじぶくろ', key: 'bag' },
  { text: 'は', kana: 'わ', key: 'topic' },
  { text: '必要', kana: 'ひつよう', key: 'need' },
  { text: 'ですか', kana: 'ですか', key: 'question' },
]
const reply = [
  { text: 'いいえ、', kana: 'いいえ', key: 'no' },
  { text: '大丈夫です', kana: 'だいじょうぶです', key: 'fine' },
]
type Step = 'listen' | 'speak' | 'check'

export function GuestScene({ registerPath }: { registerPath: string }) {
  const { t } = useTranslation()
  const [step, setStep] = useState<Step>('listen')
  const [selected, setSelected] = useState<typeof clerk[number]>()
  const [hint, setHint] = useState(false)
  const [audio, setAudio] = useState<'idle' | 'playing' | 'unavailable'>('idle')
  const speech = useRef<SpeechSynthesisUtterance | null>(null)
  const hidden = step === 'speak'

  function stop() {
    if (!speech.current) return
    speech.current = null
    window.speechSynthesis.cancel()
  }

  useEffect(() => {
    // Chrome populates the voice list asynchronously on the first request.
    window.speechSynthesis?.getVoices()
    return stop
  }, [])

  function listen() {
    if (speech.current) {
      stop()
      setAudio('idle')
      return
    }
    try {
      const synth = window.speechSynthesis
      const voice = synth?.getVoices().find(v => /^ja(-|$)/i.test(v.lang))
      if (!voice || !window.SpeechSynthesisUtterance) {
        setAudio('unavailable')
        return
      }
      const line = (tokens: typeof clerk) => tokens.map(word => word.text).join('') + '。'
      const utterance = new SpeechSynthesisUtterance(line(clerk) + (hidden ? '' : line(reply)))
      utterance.lang = 'ja-JP'
      utterance.voice = voice
      utterance.rate = 0.9
      speech.current = utterance
      const finish = (status: 'idle' | 'unavailable') => {
        if (speech.current !== utterance) return
        speech.current = null
        setAudio(status)
      }
      utterance.onend = () => finish('idle')
      utterance.onerror = () => finish('unavailable')
      setAudio('playing')
      synth.speak(utterance)
    } catch (error) {
      console.error('[guest] Japanese speech unavailable', error)
      speech.current = null
      setAudio('unavailable')
    }
  }

  function advance() {
    stop()
    setAudio('idle')
    setSelected(undefined)
    setStep(hidden ? 'check' : 'speak')
  }

  function sentence(words: typeof clerk) {
    return <p lang="ja" className={styles.sentence}>{words.map(word => (
      <button key={word.key} type="button" aria-pressed={selected === word}
        onClick={() => setSelected(selected === word ? undefined : word)}>{word.text}</button>
    ))}。</p>
  }

  return <section className={styles.scene} aria-labelledby="guest-title">
    <div className={styles.panel}>
      <div className={styles.top}>
        <span>{t('guest.try')}</span>
        <a href="#account">{t('guest.login')} →</a>
      </div>
      <h2 id="guest-title">{t('guest.title')}</h2>
      <p className={styles.guide}>{t('guest.guide')}</p>
      <div className={styles.line}>
        <span>{t('guest.clerk')}</span>
        {sentence(clerk)}
        {hint && <p>{t('guest.clerkHint')}</p>}
      </div>
      <div className={styles.line} aria-live="polite">
        <span>{t(step === 'check' ? 'guest.reference' : 'guest.you')}</span>
        {hidden ? <p className={styles.prompt}>{t('guest.prompt')}</p> : sentence(reply)}
        {hint && !hidden && <p>{t('guest.replyHint')}</p>}
      </div>
      {selected && <p className={styles.word} role="status">
        <strong lang="ja">{selected.kana}</strong> · {t(`guest.${selected.key}`)}
      </p>}
      <div className={styles.tools}>
        <button type="button" aria-pressed={hint} onClick={() => setHint(!hint)}>{t(hint ? 'guest.hide' : 'guest.hint')}</button>
        <button type="button" onClick={listen}>{audio === 'playing' ? t('guest.stop') : '🔊 ' + t('guest.play')}</button>
      </div>
      {audio === 'unavailable' && <p className={styles.fallback} role="status">{t('guest.unavailable')}</p>}
      <button type="button" className={styles.primary} onClick={advance}>
        {t(hidden ? 'guest.show' : step === 'check' ? 'guest.retry' : 'guest.cover')}
      </button>
      {step === 'check' && <Link className={styles.save} to={registerPath}>{t('guest.save')} →</Link>}
    </div>
  </section>
}
