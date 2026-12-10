/** EXIF Orientation tag (1–8) of a JPEG; 1 when absent or unreadable. */
export function jpegOrientation(bytes: Uint8Array): number {
  try {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    if (v.getUint16(0) !== 0xffd8) return 1
    let off = 2
    while (off + 4 <= v.byteLength) {
      const marker = v.getUint16(off)
      const len = v.getUint16(off + 2)
      if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) {
        const tiff = off + 10
        const le = v.getUint16(tiff) === 0x4949
        const ifd = tiff + v.getUint32(tiff + 4, le)
        const n = v.getUint16(ifd, le)
        for (let i = 0; i < n; i++) {
          const e = ifd + 2 + i * 12
          if (v.getUint16(e, le) === 0x0112) {
            const o = v.getUint16(e + 8, le)
            return o >= 1 && o <= 8 ? o : 1
          }
        }
        return 1
      }
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return 1
      off += 2 + len
    }
  } catch { /* truncated */ }
  return 1
}
