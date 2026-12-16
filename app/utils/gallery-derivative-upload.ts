import { GALLERY_MAX_BYTES, GALLERY_WIDTHS } from '~~/shared/utils/gallery-derivatives'

function asWebp(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', quality))
}

export async function appendGalleryDerivatives(formData: FormData, file: File) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    for (const target of GALLERY_WIDTHS) {
      const scale = Math.min(1, target / bitmap.width, 4096 / bitmap.height)
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx)
        continue
      try {
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
        for (const quality of [0.8, 0.72, 0.64, 0.55, 0.46, 0.38, 0.3]) {
          const variant = await asWebp(canvas, quality)
          if (variant?.type !== 'image/webp')
            break
          if (variant.size <= GALLERY_MAX_BYTES[target]) {
            formData.append(`gallery${target}`, variant, `${target}.webp`)
            break
          }
        }
      }
      finally {
        canvas.width = 0
        canvas.height = 0
      }
    }
  }
  finally {
    bitmap.close()
  }
}
