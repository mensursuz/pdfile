import { describe, expect, it } from 'vitest'
import { resolve } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { configureQpdf } from '@/lib/qpdf'
import { makePdf } from '@/test/fixtures'
import { protectPdf, unlockPdf } from './security'
import { sniffPdf } from './sniff'

configureQpdf(() => resolve('node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm'))

const open = (bytes: Uint8Array, password?: string) => getDocument({ data: bytes.slice(), password }).promise

describe('protect / unlock', () => {
  it('protects with a password that pdf.js then requires', async () => {
    const locked = await protectPdf(await makePdf(2), { userPassword: 'Şifrə123' })
    expect(sniffPdf(locked)).toBe('encrypted')
    await expect(open(locked)).rejects.toMatchObject({ name: 'PasswordException' })
    expect((await open(locked, 'Şifrə123')).numPages).toBe(2)
  })

  it('unlocks with the right password and rejects a wrong one', async () => {
    const locked = await protectPdf(await makePdf(3), { userPassword: 'abc' })
    await expect(unlockPdf(locked, 'nope')).rejects.toMatchObject({ code: 'password' })
    const open1 = await unlockPdf(locked, 'abc')
    expect(sniffPdf(open1)).toBeNull()
    expect((await PDFDocument.load(open1)).getPageCount()).toBe(3)
  })

  it('restriction-only files open without a password and can be unlocked with an empty one', async () => {
    const locked = await protectPdf(await makePdf(1), { userPassword: '', permissions: { print: false, copy: false, modify: false, annotate: false } })
    const doc = await open(locked)
    expect(doc.numPages).toBe(1)
    const perms = await doc.getPermissions()
    expect(perms).not.toBeNull()
    expect(perms).not.toContain(4) // PRINT
    expect(sniffPdf(await unlockPdf(locked, ''))).toBeNull()
  })
})
