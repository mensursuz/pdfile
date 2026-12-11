export type Slide = { jpg: Uint8Array; width: number; height: number; notes?: string }

const toBase64 = (b: Uint8Array) => {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}

/** A PowerPoint deck: one slide per page picture, the page text in the speaker notes. */
export async function writePptx(slides: Slide[], title = ''): Promise<Uint8Array> {
  const { default: PptxGenJS } = await import('pptxgenjs')
  const pptx = new PptxGenJS()
  const first = slides[0] ?? { width: 720, height: 405 }
  const W = 10, H = Math.round((10 * first.height) / first.width * 1000) / 1000
  pptx.defineLayout({ name: 'PDF', width: W, height: H })
  pptx.layout = 'PDF'
  pptx.title = title
  for (const s of slides) {
    const slide = pptx.addSlide()
    // Fit each page into the slide, centred.
    const scale = Math.min(W / s.width, H / s.height)
    const w = s.width * scale, h = s.height * scale
    slide.addImage({ data: `data:image/jpeg;base64,${toBase64(s.jpg)}`, x: (W - w) / 2, y: (H - h) / 2, w, h })
    if (s.notes) slide.addNotes(s.notes)
  }
  const out = await pptx.write({ outputType: 'uint8array' })
  return out as Uint8Array
}
