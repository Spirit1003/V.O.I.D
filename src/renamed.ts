/** What was kept while the app was still called V.O.I. moves to its new name, once. Has to run before anything reads the storage. */
try {
  for (const key of Object.keys(localStorage).filter((k) => k.startsWith('voi.'))) {
    const now = key.replace('voi.', 'void.')
    if (localStorage.getItem(now) === null) localStorage.setItem(now, localStorage.getItem(key)!)
    localStorage.removeItem(key)
  }
} catch {
  // Private browsing: nothing was kept.
}

export {}
