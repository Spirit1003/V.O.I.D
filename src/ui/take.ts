/** Taking something out of the app, chosen by looking. Every function answers with a word for the button that was looked at. */

const fileName = (name: string) => name.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'object'

/** Some browsers only allow the clipboard after a click, and then a click on the same button does it. */
const BLOCKED = 'Click to copy'

const png = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error('The picture is empty.')))))

export const copyText = (text: string) => navigator.clipboard.writeText(text).then(() => 'Copied', () => BLOCKED)

export const copyPicture = async (canvas: HTMLCanvasElement) => {
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png(canvas) })])
    return 'Copied'
  } catch {
    return BLOCKED
  }
}

export const savePicture = async (canvas: HTMLCanvasElement, name: string) => {
  try {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(await png(canvas))
    a.download = `${fileName(name)}.png`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
    return 'Saved'
  } catch {
    return 'Not saved'
  }
}
