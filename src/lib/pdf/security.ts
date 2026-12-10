import { runQpdf } from '@/lib/qpdf'
import { PdfError } from './errors'

/** Remove encryption. Needs the user (open) or owner password; '' works for restriction-only files. */
export async function unlockPdf(bytes: Uint8Array, password: string): Promise<Uint8Array> {
  const r = await runQpdf(bytes, (i, o) => [`--password=${password}`, '--decrypt', i, o])
  if (r.output) return r.output
  if (/invalid password/i.test(r.stderr)) throw new PdfError('password')
  throw new PdfError('invalid', r.stderr)
}

export type Permissions = { print: boolean; copy: boolean; modify: boolean; annotate: boolean }
export const ALL_PERMISSIONS: Permissions = { print: true, copy: true, modify: true, annotate: true }

function randomPassword() {
  const b = crypto.getRandomValues(new Uint8Array(24))
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
}

/**
 * Encrypt with AES-256. `userPassword` opens the file ('' = anyone can open, restrictions only).
 * Without an owner password a random one is used, so restrictions can't be lifted with an empty one.
 */
export async function protectPdf(
  bytes: Uint8Array,
  opts: { userPassword: string; ownerPassword?: string; permissions?: Permissions },
): Promise<Uint8Array> {
  const p = opts.permissions ?? ALL_PERMISSIONS
  const owner = opts.ownerPassword || (opts.userPassword && p === ALL_PERMISSIONS ? opts.userPassword : randomPassword())
  const r = await runQpdf(bytes, (i, o) => [
    '--encrypt', opts.userPassword, owner, '256',
    `--print=${p.print ? 'full' : 'none'}`,
    `--modify=${p.modify ? 'all' : 'none'}`,
    `--extract=${p.copy ? 'y' : 'n'}`,
    `--annotate=${p.annotate ? 'y' : 'n'}`,
    '--', i, o,
  ])
  if (!r.output) throw new PdfError(/password/i.test(r.stderr) ? 'encrypted' : 'invalid', r.stderr)
  return r.output
}
