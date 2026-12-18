import { GALLERY_MAX_BYTES, GALLERY_WIDTHS, getGalleryDerivativeFit, isGalleryWebp } from '~~/shared/utils/gallery-derivatives'

async function encodeCanvas(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, quality: number) {
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', quality))
  if (blob?.type !== 'image/webp') {
    const { encode } = await import('@jsquash/webp')
    return new Uint8Array(await encode(ctx.getImageData(0, 0, canvas.width, canvas.height), { quality: Math.round(100 * quality) }))
  }

  // Chrome adds an ICC profile to sRGB canvases. Keep only the opaque
  // canvas frame and rebuild the RIFF size, without copying metadata.
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const view = new DataView(bytes.buffer)
  for (let i = 12; i + 8 <= bytes.length;) {
    const length = view.getUint32(i + 4, true)
    const next = i + 8 + length + length % 2
    const tag = view.getUint32(i)
    if (next <= bytes.length && (tag === 0x56503820 || tag === 0x5650384C)) {
      const frame = new Uint8Array(12 + next - i)
      frame.set(bytes.subarray(0, 12))
      frame.set(bytes.subarray(i, next), 12)
      new DataView(frame.buffer).setUint32(4, frame.length - 8, true)
      return frame
    }
    i = next
  }
  return bytes
}

export async function appendGalleryDerivatives(formData: FormData, file: File) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const canvas = document.createElement('canvas')
  try {
    const ctx = canvas.getContext('2d', { alpha: false, colorSpace: 'srgb' })
    if (!ctx)
      return
    for (const target of GALLERY_WIDTHS) {
      const fit = getGalleryDerivativeFit(bitmap.width, bitmap.height, target)
      if (target >= 1600 && Math.round(bitmap.width * fit) < target) continue
      for (const factor of target >= 1600 ? [1] : [1, 0.8, 0.6, 0.4]) {
        canvas.width = Math.max(1, Math.round(bitmap.width * fit * factor))
        canvas.height = Math.max(1, Math.round(bitmap.height * fit * factor))
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
        for (const quality of [0.8, 0.68, 0.54, 0.4]) {
          const bytes = await encodeCanvas(canvas, ctx, quality)
          if (bytes.length <= GALLERY_MAX_BYTES[target] && isGalleryWebp(bytes, target)) {
            formData.append(`gallery${target}`, new Blob([bytes], { type: 'image/webp' }), `${target}.webp`)
            break
          }
        }
        if (formData.has(`gallery${target}`))
          break
      }
    }
  }
  finally {
    canvas.width = 0
    canvas.height = 0
    bitmap.close()
  }
}
