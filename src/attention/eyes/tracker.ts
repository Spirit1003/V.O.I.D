import type { FaceLandmarker } from '@mediapipe/tasks-vision'
import { type FaceReading, readFace } from './features.ts'
import { local } from '../../place.ts'

export interface TrackerState {
  status: 'off' | 'starting' | 'on' | 'failed'
  /** Whether a face is in view right now. */
  face: boolean
  problem: string
}

let engine: Promise<FaceLandmarker> | null = null

/** The same MediaPipe runtime that cuts out objects, with its face model. Everything stays on this computer. */
function loadEngine() {
  engine ??= (async () => {
    const { FaceLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision')
    const files = await FilesetResolver.forVisionTasks(local('mediapipe'))
    const make = (delegate: 'GPU' | 'CPU') => FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: local('face_landmarker.task'), delegate },
      runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true,
    })
    return make('GPU').catch(() => make('CPU'))
  })()
  engine.catch(() => { engine = null })
  return engine
}

/** Watches the viewer's face through the webcam and reports what the eyes are doing, about 30 times a second. */
export class EyeTracker {
  #state: TrackerState = { status: 'off', face: false, problem: '' }
  #listeners = new Set<() => void>()
  #readers = new Set<(reading: FaceReading | null, now: number) => void>()
  #stream: MediaStream | null = null
  #run = 0

  get = () => this.#state
  subscribe = (run: () => void) => {
    this.#listeners.add(run)
    return () => { this.#listeners.delete(run) }
  }
  onReading(run: (reading: FaceReading | null, now: number) => void) {
    this.#readers.add(run)
    return () => { this.#readers.delete(run) }
  }
  #set(patch: Partial<TrackerState>) {
    if (Object.entries(patch).every(([k, v]) => this.#state[k as keyof TrackerState] === v)) return
    this.#state = { ...this.#state, ...patch }
    this.#listeners.forEach((run) => run())
  }

  async start() {
    if (this.#state.status === 'starting' || this.#state.status === 'on') return
    const run = ++this.#run
    this.#set({ status: 'starting', face: false, problem: '' })
    let stream: MediaStream | null = null
    try {
      // The browser shares one webcam between this and the picture of the world.
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
      })
      const landmarker = await loadEngine()
      const video = document.createElement('video')
      video.muted = true
      video.playsInline = true
      video.srcObject = stream
      await video.play()
      if (run !== this.#run) return stream.getTracks().forEach((t) => t.stop())
      this.#stream = stream
      stream.getVideoTracks()[0].addEventListener('ended', () => {
        if (run === this.#run) this.#fail('The webcam was disconnected, so the mouse is back in charge.')
      })
      this.#set({ status: 'on' })
      this.#watch(landmarker, video, run)
    } catch (error) {
      stream?.getTracks().forEach((t) => t.stop())
      if (run !== this.#run) return
      console.warn('Eye control could not start.', error)
      const name = (error as DOMException).name
      this.#fail(
        name === 'NotAllowedError' ? 'Camera access is blocked. Allow it from the icon in the address bar, then try again.'
          : name === 'NotFoundError' ? 'No webcam was found.'
          : name === 'NotReadableError' ? 'Another app is using the webcam. Close it and try again.'
          : 'Eye control could not start on this computer.',
      )
    }
  }

  stop() {
    this.#run++
    this.#release()
    this.#set({ status: 'off', face: false, problem: '' })
  }

  #fail(problem: string) {
    this.#run++
    this.#release()
    this.#set({ status: 'failed', face: false, problem })
  }

  #release() {
    this.#stream?.getTracks().forEach((t) => t.stop())
    this.#stream = null
  }

  #watch(landmarker: FaceLandmarker, video: HTMLVideoElement, run: number) {
    let last = 0
    const look = () => {
      if (run !== this.#run) return
      video.requestVideoFrameCallback(look)
      // Its clock must always move forward, also after a restart.
      const now = Math.max(performance.now(), last + 1)
      last = now
      const seen = landmarker.detectForVideo(video, now)
      const points = seen.faceLandmarks[0]
      const reading = points
        ? readFace(points, seen.facialTransformationMatrixes[0]?.data ?? [],
          Object.fromEntries((seen.faceBlendshapes[0]?.categories ?? []).map((c) => [c.categoryName, c.score])), video.videoWidth / video.videoHeight)
        : null
      this.#set({ face: !!reading })
      this.#readers.forEach((read) => read(reading, now))
    }
    video.requestVideoFrameCallback(look)
  }
}
