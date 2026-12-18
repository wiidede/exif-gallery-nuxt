export const GALLERY_WIDTHS = [480, 960, 1600, 2048, 2560, 3200] as const
export type GalleryWidth = typeof GALLERY_WIDTHS[number]

export const GALLERY_DERIVATIVE_PREFIX = 'gallery-derivatives-v1/'
export const GALLERY_MAX_BYTES: Record<GalleryWidth, number> = { 480: 80_000, 960: 160_000, 1600: 350_000, 2048: 550_000, 2560: 800_000, 3200: 1_150_000 }

export function getGalleryDerivativeKey(id: string, width: string | GalleryWidth) {
  if (!/^[\w-]{1,48}$/.test(id) || !/^(?:480|960|1600|2048|2560|3200)$/.test(String(width)))
    return null
  return `${GALLERY_DERIVATIVE_PREFIX}${id}/${width}.webp`
}

export function isGalleryDerivativePath(path: string) {
  // Reject both literal and URL-encoded access via the legacy raw blob route.
  let current = path
  for (;;) {
    if (/(?:^|[/\\])gallery-derivatives-v1(?:[/\\]|$)/i.test(current))
      return true
    try {
      const next = decodeURIComponent(current)
      if (next === current)
        return false
      current = next
    }
    catch {
      return true
    }
  }
}

export function isGalleryWebp(bytes: Uint8Array, width: GalleryWidth) {
  if (bytes.length < 20 || bytes.length > GALLERY_MAX_BYTES[width])
    return false
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const four = (idx: number) => String.fromCharCode(...bytes.subarray(idx, idx + 4))
  if (four(0) !== 'RIFF' || four(8) !== 'WEBP' || view.getUint32(4, true) !== bytes.length - 8)
    return false

  let frameCount = 0
  let i = 12
  const validFrame = (w: number, h: number) => w > 0 && (width >= 1600 ? w === width : w <= width) && h > 0 && h <= 4096
  while (i + 8 <= bytes.length) {
    const tag = four(i)
    const length = view.getUint32(i + 4, true)
    const start = i + 8
    const next = start + length + (length % 2)
    if (next > bytes.length)
      return false
    if (tag === 'VP8 ') {
      if (length < 10 || bytes[start + 3] !== 0x9D || bytes[start + 4] !== 0x01 || bytes[start + 5] !== 0x2A
        || !validFrame(view.getUint16(start + 6, true) & 0x3FFF, view.getUint16(start + 8, true) & 0x3FFF)) {
        return false
      }
      frameCount++
    }
    else if (tag === 'VP8L') {
      if (length < 5 || bytes[start] !== 0x2F)
        return false
      const bits = view.getUint32(start + 1, true)
      if (!validFrame((bits & 0x3FFF) + 1, ((bits >>> 14) & 0x3FFF) + 1))
        return false
      frameCount++
    }
    else if (tag === 'VP8X') {
      if (length !== 10 || start !== 20 || (bytes[start]! & ~0x10) !== 0)
        return false
      const u24 = (offset: number) => view.getUint16(offset, true) + bytes[offset + 2]! * 65536
      if (!validFrame(u24(start + 4) + 1, u24(start + 7) + 1))
        return false
    }
    else if (tag !== 'ALPH') {
      // No EXIF/XMP/ICC, animated frames or unknown payloads in derivatives.
      return false
    }
    i = next
  }
  return frameCount === 1 && i === bytes.length
}

export const GALLERY_DETAIL_WIDTHS = [1600, 2048, 2560, 3200] as const
export function getGalleryDetailManifestKey(id: string) {
  return /^[\w-]{1,48}$/.test(id) ? `${GALLERY_DERIVATIVE_PREFIX}${id}/manifest.json` : null
}
export function galleryDetailWidths(value: unknown) {
  return Array.isArray(value) ? GALLERY_DETAIL_WIDTHS.filter(width => value.includes(width)) : []
}

export function getGalleryDerivativeFit(sourceWidth: number, sourceHeight: number, target: GalleryWidth) {
  const maxHeight = target >= 1600 ? 4096 : target * 1.7
  return Math.min(1, target / sourceWidth, maxHeight / sourceHeight)
}
