import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Camera, X } from 'lucide-react'
import { Button } from '@/components/ui/button'

/** Live camera (getUserMedia) with a capture button. Calls onUnavailable if access fails. */
export function CameraCapture({ onCapture, onClose, onUnavailable }: {
  onCapture: (file: File) => void
  onClose: () => void
  onUnavailable: () => void
}) {
  const { t } = useTranslation()
  const video = useRef<HTMLVideoElement>(null)
  const [ready, setReady] = useState(false)
  const [flash, setFlash] = useState(false)

  useEffect(() => {
    let stream: MediaStream | undefined
    let cancelled = false
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1920 } }, audio: false })
      .then((s) => {
        if (cancelled) { s.getTracks().forEach((tr) => tr.stop()); return }
        stream = s
        if (video.current) { video.current.srcObject = s; void video.current.play(); setReady(true) }
      })
      .catch(() => !cancelled && onUnavailable())
    return () => { cancelled = true; stream?.getTracks().forEach((tr) => tr.stop()) }
  }, [onUnavailable])

  const capture = () => {
    const v = video.current
    if (!v || !v.videoWidth) return
    const canvas = document.createElement('canvas')
    canvas.width = v.videoWidth
    canvas.height = v.videoHeight
    canvas.getContext('2d')!.drawImage(v, 0, 0)
    canvas.toBlob((b) => {
      if (b) onCapture(new File([b], `scan-${Date.now()}.jpg`, { type: 'image/jpeg' }))
    }, 'image/jpeg', 0.92)
    setFlash(true)
    setTimeout(() => setFlash(false), 150)
  }

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-xl bg-black">
        <video ref={video} playsInline muted className="mx-auto max-h-[60dvh] w-full object-contain" />
        {flash && <div className="absolute inset-0 bg-white/70" />}
      </div>
      <div className="flex justify-center gap-3">
        <Button size="lg" onClick={capture} disabled={!ready}><Camera /> {t('scan.capture')}</Button>
        <Button size="lg" variant="outline" onClick={onClose}><X /> {t('scan.closeCamera')}</Button>
      </div>
    </div>
  )
}
