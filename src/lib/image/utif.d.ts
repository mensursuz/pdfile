declare module 'utif' {
  type Ifd = Record<string, number[]> & { width?: number; height?: number; data?: Uint8Array }
  const UTIF: {
    decode(buf: ArrayBuffer): Ifd[]
    decodeImage(buf: ArrayBuffer, ifd: Ifd): void
    toRGBA8(ifd: Ifd): Uint8Array
  }
  export default UTIF
}
