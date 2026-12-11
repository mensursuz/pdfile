// Compound File Binary (OLE2) reader: the container of old .doc, .xls and .ppt files.
// Returns every stream by its path ("WordDocument", "ObjectPool/_123/Ole"...).

const FREE = 0xffffffff, END = 0xfffffffe

export class CfbError extends Error {}

export function readCfb(bytes: Uint8Array): Map<string, Uint8Array> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const sig = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
  if (bytes.length < 512 || sig.some((b, i) => bytes[i] !== b)) throw new CfbError('not an OLE compound file')
  const u16 = (o: number) => dv.getUint16(o, true)
  const u32 = (o: number) => dv.getUint32(o, true)
  const secSize = 1 << u16(30), miniSize = 1 << u16(32)
  const nFat = u32(44), dirStart = u32(48), miniCutoff = u32(56), miniFatStart = u32(60), nMiniFat = u32(64), difStart = u32(68)
  const sector = (n: number) => 512 + n * secSize
  const MAX = Math.ceil(bytes.length / secSize) + 8

  // FAT sector list from the header's DIFAT and the DIFAT chain.
  const fatSecs: number[] = []
  for (let i = 0; i < 109 && fatSecs.length < nFat; i++) fatSecs.push(u32(76 + i * 4))
  for (let s = difStart, guard = 0; s !== END && s !== FREE && fatSecs.length < nFat && guard < MAX; guard++) {
    const o = sector(s)
    for (let i = 0; i < secSize / 4 - 1 && fatSecs.length < nFat; i++) fatSecs.push(u32(o + i * 4))
    s = u32(o + secSize - 4)
  }
  const fat: number[] = []
  for (const s of fatSecs) { const o = sector(s); for (let i = 0; i < secSize / 4; i++) fat.push(o + i * 4 + 4 <= bytes.length ? u32(o + i * 4) : FREE) }

  const chain = (start: number, table: number[]) => {
    const out: number[] = []
    const seen = new Set<number>()
    for (let s = start; s !== END && s !== FREE && s < table.length && !seen.has(s); s = table[s]) { seen.add(s); out.push(s) }
    return out
  }
  const readChain = (start: number, size?: number) => {
    const secs = chain(start, fat)
    const out = new Uint8Array(secs.length * secSize)
    secs.forEach((s, i) => out.set(bytes.subarray(sector(s), Math.min(bytes.length, sector(s) + secSize)), i * secSize))
    return size === undefined ? out : out.subarray(0, Math.min(size, out.length))
  }

  // Directory entries (128 bytes each).
  const dir = readChain(dirStart)
  const ddv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength)
  type Entry = { name: string; type: number; left: number; right: number; child: number; start: number; size: number }
  const entries: Entry[] = []
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const nameLen = ddv.getUint16(o + 64, true)
    let name = ''
    for (let i = 0; i < Math.max(0, nameLen / 2 - 1); i++) name += String.fromCharCode(ddv.getUint16(o + i * 2, true))
    entries.push({ name, type: dir[o + 66], left: ddv.getUint32(o + 68, true), right: ddv.getUint32(o + 72, true), child: ddv.getUint32(o + 76, true), start: ddv.getUint32(o + 116, true), size: ddv.getUint32(o + 120, true) })
  }
  const root = entries[0]
  if (!root) throw new CfbError('empty compound file')

  // Mini stream: small streams live in the root entry's chain, in 64-byte sectors.
  const miniStream = readChain(root.start, root.size)
  const miniFat: number[] = []
  const mf = readChain(miniFatStart, nMiniFat * secSize)
  const mdv = new DataView(mf.buffer, mf.byteOffset, mf.byteLength)
  for (let i = 0; i + 4 <= mf.length; i += 4) miniFat.push(mdv.getUint32(i, true))
  const readMini = (start: number, size: number) => {
    const secs = chain(start, miniFat)
    const out = new Uint8Array(secs.length * miniSize)
    secs.forEach((s, i) => out.set(miniStream.subarray(s * miniSize, s * miniSize + miniSize), i * miniSize))
    return out.subarray(0, Math.min(size, out.length))
  }

  const out = new Map<string, Uint8Array>()
  const visit = (id: number, prefix: string, depth: number) => {
    if (id === FREE || id >= entries.length || depth > 512) return
    const e = entries[id]
    visit(e.left, prefix, depth + 1)
    visit(e.right, prefix, depth + 1)
    if (e.type === 2) out.set(prefix + e.name, e.size < miniCutoff ? readMini(e.start, e.size) : readChain(e.start, e.size))
    else if (e.type === 1) visit(e.child, `${prefix}${e.name}/`, depth + 1)
  }
  visit(root.child, '', 0)
  return out
}
