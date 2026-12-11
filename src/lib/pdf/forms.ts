import fontkit from '@pdf-lib/fontkit'
import { PDFButton, PDFCheckBox, PDFDropdown, PDFOptionList, PDFRadioGroup, PDFSignature, PDFTextField, type PDFField } from 'pdf-lib'
import { loadPdf } from './load'

export type FieldType = 'text' | 'checkbox' | 'radio' | 'dropdown' | 'list' | 'other'
export type FieldValue = string | boolean | string[]
export type FieldInfo = {
  name: string
  type: FieldType
  value: FieldValue
  options?: string[]
  multiline?: boolean
  maxLength?: number
  readOnly: boolean
  page: number // first page the field appears on (-1 if unknown)
}

function typeOf(f: PDFField): FieldType {
  if (f instanceof PDFTextField) return 'text'
  if (f instanceof PDFCheckBox) return 'checkbox'
  if (f instanceof PDFRadioGroup) return 'radio'
  if (f instanceof PDFDropdown) return 'dropdown'
  if (f instanceof PDFOptionList) return 'list'
  return 'other'
}

/** List the form's fields with their current values, in page order. */
export async function readFields(bytes: Uint8Array): Promise<FieldInfo[]> {
  const doc = await loadPdf(bytes)
  const pages = doc.getPages().map((p) => p.ref)
  const out: FieldInfo[] = []
  for (const f of doc.getForm().getFields()) {
    if (f instanceof PDFButton || f instanceof PDFSignature) continue
    const type = typeOf(f)
    const w = f.acroField.getWidgets()[0]
    const pRef = w?.P()
    const page = pRef ? pages.findIndex((r) => r === pRef) : -1
    const info: FieldInfo = { name: f.getName(), type, value: '', readOnly: f.isReadOnly(), page }
    if (f instanceof PDFTextField) {
      info.value = f.getText() ?? ''
      info.multiline = f.isMultiline()
      info.maxLength = f.getMaxLength()
    } else if (f instanceof PDFCheckBox) info.value = f.isChecked()
    else if (f instanceof PDFRadioGroup) { info.value = f.getSelected() ?? ''; info.options = f.getOptions() }
    else if (f instanceof PDFDropdown) { info.value = f.getSelected()[0] ?? ''; info.options = f.getOptions() }
    else if (f instanceof PDFOptionList) { info.value = f.getSelected(); info.options = f.getOptions() }
    out.push(info)
  }
  return out.sort((a, b) => (a.page === -1 ? 1e9 : a.page) - (b.page === -1 ? 1e9 : b.page))
}

/**
 * Fill fields by name; `flatten` bakes the values into the page so they can't be changed.
 * Appearances use the embedded Noto Sans so Azerbaijani and Cyrillic text show correctly.
 */
export async function fillForm(bytes: Uint8Array, values: Record<string, FieldValue>, opts: { flatten: boolean }, fontBytes: Uint8Array): Promise<Uint8Array> {
  const doc = await loadPdf(bytes)
  doc.registerFontkit(fontkit)
  const font = await doc.embedFont(fontBytes, { subset: false })
  const form = doc.getForm()
  for (const [name, v] of Object.entries(values)) {
    const f = form.getFieldMaybe(name)
    if (!f || f.isReadOnly()) continue
    if (f instanceof PDFTextField && typeof v === 'string') {
      const max = f.getMaxLength()
      f.setText(max !== undefined ? v.slice(0, max) : v)
    } else if (f instanceof PDFCheckBox) {
      if (v) f.check(); else f.uncheck()
    } else if (f instanceof PDFRadioGroup && typeof v === 'string') {
      if (v) f.select(v); else f.clear()
    } else if (f instanceof PDFDropdown && typeof v === 'string') {
      if (v) f.select(v); else f.clear()
    } else if (f instanceof PDFOptionList && Array.isArray(v)) {
      if (v.length) f.select(v); else f.clear()
    }
  }
  form.updateFieldAppearances(font)
  if (opts.flatten) form.flatten({ updateFieldAppearances: false })
  return doc.save({ updateFieldAppearances: false })
}
