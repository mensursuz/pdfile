import { lazy, type ComponentType, type LazyExoticComponent } from 'react'
import {
  Combine, Scissors, Trash2, FileOutput, LayoutGrid, Camera, Minimize2, ScanText, Image,
  FileImage, Images, FileText, RotateCw, ListOrdered, Stamp, Crop, PenLine, FormInput,
  Unlock, Lock, Signature, EyeOff, GitCompare, Wrench, Archive, FileType2, Sheet, Presentation, FileCode, FileSpreadsheet, FileType, MonitorPlay, Shuffle, Grid2x2, Tag, ShieldCheck, ChartPie, Layers, ScanSearch, type LucideIcon,
} from 'lucide-react'

export type ToolGroup = 'organize' | 'optimize' | 'toPdf' | 'fromPdf' | 'edit' | 'security'

export interface ToolDef {
  id: string
  path: string
  group: ToolGroup
  icon: LucideIcon
  /** Absent → shown on the home page as "coming soon". */
  component?: LazyExoticComponent<ComponentType>
}

export const groups: ToolGroup[] = ['organize', 'optimize', 'toPdf', 'fromPdf', 'edit', 'security']

export const tools: ToolDef[] = [
  { id: 'merge', path: 'merge', group: 'organize', icon: Combine, component: lazy(() => import('./merge/MergeTool')) },
  { id: 'split', path: 'split', group: 'organize', icon: Scissors, component: lazy(() => import('./split/SplitTool')) },
  { id: 'alternate', path: 'alternate-mix', group: 'organize', icon: Shuffle, component: lazy(() => import('./alternate/AlternateTool')) },
  { id: 'nup', path: 'pages-per-sheet', group: 'organize', icon: Grid2x2, component: lazy(() => import('./nup/NupTool')) },
  { id: 'removePages', path: 'remove-pages', group: 'organize', icon: Trash2, component: lazy(() => import('./pages/RemovePagesTool')) },
  { id: 'extractPages', path: 'extract-pages', group: 'organize', icon: FileOutput, component: lazy(() => import('./pages/ExtractPagesTool')) },
  { id: 'organize', path: 'organize', group: 'organize', icon: LayoutGrid, component: lazy(() => import('./organize/OrganizeTool')) },
  { id: 'scan', path: 'scan', group: 'organize', icon: Camera, component: lazy(() => import('./scan/ScanTool')) },
  { id: 'compress', path: 'compress', group: 'optimize', icon: Minimize2, component: lazy(() => import('./compress/CompressTool')) },
  { id: 'ocr', path: 'ocr', group: 'optimize', icon: ScanText, component: lazy(() => import('./ocr/OcrTool')) },
  { id: 'repair', path: 'repair', group: 'optimize', icon: Wrench, component: lazy(() => import('./repair/RepairTool')) },
  { id: 'pdfa', path: 'pdf-to-pdfa', group: 'optimize', icon: Archive, component: lazy(() => import('./pdfa/PdfaTool')) },
  { id: 'sizeAnalyzer', path: 'size-analyzer', group: 'optimize', icon: ChartPie, component: lazy(() => import('./size/SizeTool')) },
  { id: 'imageToPdf', path: 'image-to-pdf', group: 'toPdf', icon: Image, component: lazy(() => import('./image-to-pdf/ImageToPdfTool')) },
  { id: 'wordToPdf', path: 'word-to-pdf', group: 'toPdf', icon: FileType, component: lazy(() => import('./to-pdf/WordToPdfTool')) },
  { id: 'excelToPdf', path: 'excel-to-pdf', group: 'toPdf', icon: FileSpreadsheet, component: lazy(() => import('./to-pdf/ExcelToPdfTool')) },
  { id: 'pptToPdf', path: 'powerpoint-to-pdf', group: 'toPdf', icon: MonitorPlay, component: lazy(() => import('./to-pdf/PptToPdfTool')) },
  { id: 'htmlToPdf', path: 'html-to-pdf', group: 'toPdf', icon: FileCode, component: lazy(() => import('./to-pdf/HtmlToPdfTool')) },
  { id: 'pdfToImage', path: 'pdf-to-image', group: 'fromPdf', icon: FileImage, component: lazy(() => import('./pdf-to-image/PdfToImageTool')) },
  { id: 'extractImages', path: 'extract-images', group: 'fromPdf', icon: Images, component: lazy(() => import('./extract-images/ExtractImagesTool')) },
  { id: 'pdfToWord', path: 'pdf-to-word', group: 'fromPdf', icon: FileType2, component: lazy(() => import('./pdf-to-office/PdfToWordTool')) },
  { id: 'pdfToExcel', path: 'pdf-to-excel', group: 'fromPdf', icon: Sheet, component: lazy(() => import('./pdf-to-office/PdfToExcelTool')) },
  { id: 'pdfToPpt', path: 'pdf-to-powerpoint', group: 'fromPdf', icon: Presentation, component: lazy(() => import('./pdf-to-office/PdfToPptTool')) },
  { id: 'pdfToText', path: 'pdf-to-text', group: 'fromPdf', icon: FileText, component: lazy(() => import('./pdf-to-text/PdfToTextTool')) },
  { id: 'rotate', path: 'rotate', group: 'edit', icon: RotateCw, component: lazy(() => import('./rotate/RotateTool')) },
  { id: 'pageNumbers', path: 'page-numbers', group: 'edit', icon: ListOrdered, component: lazy(() => import('./page-numbers/PageNumbersTool')) },
  { id: 'watermark', path: 'watermark', group: 'edit', icon: Stamp, component: lazy(() => import('./watermark/WatermarkTool')) },
  { id: 'crop', path: 'crop', group: 'edit', icon: Crop, component: lazy(() => import('./crop/CropTool')) },
  { id: 'edit', path: 'edit', group: 'edit', icon: PenLine, component: lazy(() => import('./edit/EditTool')) },
  { id: 'forms', path: 'forms', group: 'edit', icon: FormInput, component: lazy(() => import('./forms/FormsTool')) },
  { id: 'flatten', path: 'flatten', group: 'edit', icon: Layers, component: lazy(() => import('./flatten/FlattenTool')) },
  { id: 'metadata', path: 'metadata', group: 'edit', icon: Tag, component: lazy(() => import('./metadata/MetadataTool')) },
  { id: 'unlock', path: 'unlock', group: 'security', icon: Unlock, component: lazy(() => import('./unlock/UnlockTool')) },
  { id: 'protect', path: 'protect', group: 'security', icon: Lock, component: lazy(() => import('./protect/ProtectTool')) },
  { id: 'sign', path: 'sign', group: 'security', icon: Signature, component: lazy(() => import('./sign/SignTool')) },
  { id: 'redact', path: 'redact', group: 'security', icon: EyeOff, component: lazy(() => import('./redact/RedactTool')) },
  { id: 'redactionCheck', path: 'redaction-check', group: 'security', icon: ScanSearch, component: lazy(() => import('./redaction-check/RedactionCheckTool')) },
  { id: 'privacy', path: 'privacy-check', group: 'security', icon: ShieldCheck, component: lazy(() => import('./privacy/PrivacyTool')) },
  { id: 'compare', path: 'compare', group: 'security', icon: GitCompare, component: lazy(() => import('./compare/CompareTool')) },
]

export const toolById = (id: string) => tools.find((t) => t.id === id)
