import './renamed.ts'
import { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/mona-sans/standard.css'
import './styles.css'
import { App } from './App.tsx'

// Written out here instead of imported, because only then does the bundler leave the file out.
const Sandbox = import.meta.env.MODE === 'sandbox' ? lazy(() => import('./sandbox/Sandbox.tsx')) : null
const inSandbox = location.pathname.replace(/\/$/, '') === '/sandbox'

createRoot(document.getElementById('root')!).render(Sandbox && inSandbox ? <Suspense><Sandbox /></Suspense> : <App />)
