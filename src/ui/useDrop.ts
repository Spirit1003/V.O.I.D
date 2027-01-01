import { useEffect, useRef, useState } from 'react'

/** Files can be dropped anywhere. True while some are held over the page. */
export function useDrop(onFiles: (files: File[]) => void, onFilm: () => void) {
  const [over, setOver] = useState(false)
  const run = useRef(onFiles)
  run.current = onFiles
  const film = useRef(onFilm)
  film.current = onFilm
  useEffect(() => {
    const stop = new AbortController()
    /** Every element on the way reports its own coming and going, so they are counted. */
    let depth = 0
    const on = (type: 'dragenter' | 'dragover' | 'dragleave' | 'drop', act: (e: DragEvent) => void) =>
      window.addEventListener(type, (e) => {
        if (!e.dataTransfer?.types.includes('Files')) return
        // Without this the browser would leave the app to show the file.
        e.preventDefault()
        act(e)
      }, { signal: stop.signal })
    on('dragenter', (e) => {
      depth++
      setOver(true)
      if ([...e.dataTransfer!.items].some((i) => i.type.startsWith('video/'))) film.current()
    })
    on('dragover', () => {})
    on('dragleave', () => { if (--depth <= 0) { depth = 0; setOver(false) } })
    on('drop', (e) => {
      depth = 0
      setOver(false)
      run.current([...e.dataTransfer!.files])
    })
    return () => stop.abort()
  }, [])
  return over
}
