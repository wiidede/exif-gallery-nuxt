export interface RemoteExifPhoto {
  id: string
  fileName: string
  fileModified: string | null
  jpeg: string | null
  webp: string | null
  avif: string | null
  thumbnail: string | null
  title: string | null
  caption: string | null
  semanticDescription: string | null
  tags: string | null
  make: string | null
  model: string | null
  focalLength: number | null
  focalLengthIn35mmFormat: number | null
  lensMake: string | null
  lensModel: string | null
  fNumber: number | null
  iso: number | null
  exposureTime: number | null
  exposureCompensation: number | null
  locationName: string | null
  latitude: number | null
  longitude: number | null
  takenAt: string | null
  aspectRatio: number | null
  priorityOrder: number | null
  hidden: boolean | null
  createdAt: string | null
  updatedAt: string | null
}

export interface RemotePhotosResponse {
  data: RemoteExifPhoto[]
  hasMore: boolean
  limit: number
  offset: number
}

export interface RemoteTag {
  id: string
  name: string
  photoCount: number
  createdAt: string | null
}

export interface GalleryPhoto {
  id: string
  fileName: string
  /** 优先 WebP，其次 AVIF，最后 JPEG 原图（适合未启用 CF Images 时直接加载） */
  src: string
  /** 优先 400px 缩略图，历史迁移未生成缩略图时回退到原图 */
  thumbnailSrc: string
  /** 原始 JPEG 链接（用于查看原图或拼接 /cdn-cgi/image） */
  originalSrc: string
  variants: {
    jpeg: string | null
    webp: string | null
    avif: string | null
    thumbnail: string | null
  }
  aspectRatio: number
  title: string
  caption: string
  semanticDescription: string
  tags: string[]
  exif: {
    make: string | null
    model: string | null
    lensMake: string | null
    lensModel: string | null
    focalLength: number | null
    focalLength35mm: number | null
    fNumber: number | null
    apertureFormatted: string | null
    iso: number | null
    exposureTime: number | null
    shutterSpeedFormatted: string | null
    exposureCompensation: number | null
    locationName: string | null
    latitude: number | null
    longitude: number | null
    takenAt: string | null
  }
  createdAt: string | null
}

export interface FetchPhotosParams {
  limit?: number
  offset?: number
  orderBy?: 'takenAt' | 'createdAt'
  order?: 'desc' | 'asc'
  tag?: string | string[]
  camera?: string
  lens?: string
  search?: string
}

/** 将小数快门时间（秒）格式化为摄影常见字符串，如 0.004 -> "1/250s" */
export function formatExposureTime(seconds: number | null | undefined): string | null {
  if (!seconds || seconds <= 0)
    return null
  if (seconds >= 1) {
    const rounded = Number.isInteger(seconds) ? seconds : Number(seconds.toFixed(1))
    return `${rounded}s`
  }
  const denominator = Math.round(1 / seconds)
  return denominator > 1 ? `1/${denominator}s` : `${seconds}s`
}

export function buildR2Url(r2PublicDomain: string, objectKey: string | null | undefined): string | null {
  if (!objectKey)
    return null
  if (/^https?:\/\//i.test(objectKey))
    return objectKey
  const base = r2PublicDomain.replace(/\/+$/, '')
  const key = objectKey.replace(/^\/+/, '')
  return `${base}/${key}`
}

export function adaptExifPhoto(raw: RemoteExifPhoto, r2PublicDomain: string): GalleryPhoto {
  const jpeg = buildR2Url(r2PublicDomain, raw.jpeg)
  const webp = buildR2Url(r2PublicDomain, raw.webp)
  const avif = buildR2Url(r2PublicDomain, raw.avif)
  const thumbnail = buildR2Url(r2PublicDomain, raw.thumbnail)

  const src = webp || avif || jpeg || thumbnail || ''
  const thumbnailSrc = thumbnail || src
  const originalSrc = jpeg || src

  return {
    id: raw.id,
    fileName: raw.fileName,
    src,
    thumbnailSrc,
    originalSrc,
    variants: { jpeg, webp, avif, thumbnail },
    aspectRatio: raw.aspectRatio && raw.aspectRatio > 0 ? raw.aspectRatio : 1.5,
    title: raw.title || '',
    caption: raw.caption || '',
    semanticDescription: raw.semanticDescription || '',
    tags: raw.tags
      ? raw.tags.split(',').map(t => t.trim()).filter(Boolean)
      : [],
    exif: {
      make: raw.make,
      model: raw.model,
      lensMake: raw.lensMake,
      lensModel: raw.lensModel,
      focalLength: raw.focalLength,
      focalLength35mm: raw.focalLengthIn35mmFormat,
      fNumber: raw.fNumber,
      apertureFormatted: raw.fNumber ? `f/${raw.fNumber}` : null,
      iso: raw.iso,
      exposureTime: raw.exposureTime,
      shutterSpeedFormatted: formatExposureTime(raw.exposureTime),
      exposureCompensation: raw.exposureCompensation,
      locationName: raw.locationName,
      latitude: raw.latitude,
      longitude: raw.longitude,
      takenAt: raw.takenAt,
    },
    createdAt: raw.createdAt,
  }
}

export function createExifGalleryClient(options: {
  apiBaseUrl: string
  r2PublicDomain: string
}) {
  const apiBase = options.apiBaseUrl.replace(/\/+$/, '')

  return {
    async getPhotos(params: FetchPhotosParams = {}) {
      const searchParams = new URLSearchParams()
      if (params.limit !== undefined)
        searchParams.set('limit', String(params.limit))
      if (params.offset !== undefined)
        searchParams.set('offset', String(params.offset))
      if (params.orderBy)
        searchParams.set('orderBy', params.orderBy)
      if (params.order)
        searchParams.set('order', params.order)
      if (params.camera)
        searchParams.set('camera', params.camera)
      if (params.lens)
        searchParams.set('lens', params.lens)
      if (params.search)
        searchParams.set('search', params.search)
      if (params.tag) {
        const tags = Array.isArray(params.tag) ? params.tag : [params.tag]
        for (const t of tags) {
          if (t)
            searchParams.append('tag', t)
        }
      }

      const qs = searchParams.toString()
      const res = await fetch(`${apiBase}/api/photos${qs ? `?${qs}` : ''}`)
      if (!res.ok)
        throw new Error(`Failed to fetch photos: HTTP ${res.status}`)

      const json = (await res.json()) as RemotePhotosResponse
      return {
        photos: json.data.map(item => adaptExifPhoto(item, options.r2PublicDomain)),
        hasMore: json.hasMore,
        limit: json.limit,
        offset: json.offset,
      }
    },

    async getPhotoById(id: string) {
      const res = await fetch(`${apiBase}/api/photos/${encodeURIComponent(id)}`)
      if (!res.ok)
        throw new Error(`Failed to fetch photo ${id}: HTTP ${res.status}`)
      const json = (await res.json()) as RemoteExifPhoto
      return adaptExifPhoto(json, options.r2PublicDomain)
    },

    async getTags(params: { limit?: number, offset?: number } = {}) {
      const searchParams = new URLSearchParams()
      if (params.limit !== undefined)
        searchParams.set('limit', String(params.limit))
      if (params.offset !== undefined)
        searchParams.set('offset', String(params.offset))
      const qs = searchParams.toString()
      const res = await fetch(`${apiBase}/api/tags${qs ? `?${qs}` : ''}`)
      if (!res.ok)
        throw new Error(`Failed to fetch tags: HTTP ${res.status}`)
      return (await res.json()) as { data: RemoteTag[] }
    },
  }
}
