import { useCallback, useEffect, useRef, useState } from 'react'

/** Reads a text aloud with the voice of the browser. */
export function useVoice() {
  const [talking, setTalking] = useState(false)
  const [since, setSince] = useState(0)
  const current = useRef<SpeechSynthesisUtterance | null>(null)
  const hush = useCallback(() => {
    window.speechSynthesis?.cancel()
    setTalking(false)
  }, [])
  const say = useCallback((text: string) => {
    if (!window.speechSynthesis) return
    window.speechSynthesis.cancel()
    const voice = new SpeechSynthesisUtterance(text)
    voice.lang = 'en'
    // Cancelling an old one is reported late, and must not end the new one.
    const mine = (current.current = voice)
    voice.onend = voice.onerror = () => current.current === mine && setTalking(false)
    setTalking(true)
    setSince(performance.now())
    window.speechSynthesis.speak(voice)
  }, [])
  useEffect(() => hush, [hush])
  return { talking, since, say, hush }
}
