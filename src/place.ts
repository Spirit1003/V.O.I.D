/** The online demo: fixed files on a web host, with no server behind them. Only `--mode pages` builds it. */
export const ONLINE = import.meta.env.MODE === 'pages'

const BASE = import.meta.env.BASE_URL

/** Where a file from `public` is, also when the app does not stand at the root of its site. */
export const local = (path: string) => BASE + path
/** The same as a full address, which a worker needs. Without the slash at the end. */
export const home = () => new URL(BASE, location.href).href.replace(/\/$/, '')

/** Recordings name their pictures from the root, so these are moved along with the app. */
export const moved = (json: string, base: string) => json.replace(/"\/(demo|sandbox)\//g, `"${base}$1/`)
export const recorded = (path: string) => fetch(local(path)).then((r) => r.text()).then((text) => JSON.parse(moved(text, BASE)))
