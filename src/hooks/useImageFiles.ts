import { useFileSet } from './useFileSet'
import { disposeImage, loadImageFiles, type LoadedImage } from '@/lib/image/normalize'

export const useImageFiles = () => useFileSet<LoadedImage>(loadImageFiles, disposeImage, true)
export type ImageFiles = ReturnType<typeof useImageFiles>
