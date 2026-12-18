import { GALLERY_MAX_BYTES, getGalleryDerivativeKey } from '~~/shared/utils/gallery-derivatives'

const imageHeaders = { 'Content-Type': 'image/webp', 'X-Content-Type-Options': 'nosniff' }

export async function galleryDerivativeResponse(input: {
  id: string
  variant: string
  origin: string
  isPublic: (id: string) => Promise<boolean>
  getImage: (key: string) => Promise<Blob | null>
  cache?: Pick<Cache, 'match' | 'put'>
}) {
  const { id, variant, origin, isPublic, getImage, cache } = input
  const width = variant === '480.webp' ? 480 : variant === '960.webp' ? 960
    : variant === '1600.webp' ? 1600 : variant === '2048.webp' ? 2048 : undefined
  const key = width && getGalleryDerivativeKey(id, width)
  const response = (body: ReadableStream | null, status = 200) => new Response(body, {
    status,
    headers: { ...(status === 200 ? imageHeaders : {}), 'Cache-Control': 'no-store' },
  })

  // Check current D1 visibility even for warmed byte entries. Never cache the
  // public HTTP response or consult cache before validating visibility.
  if (!key || !width || !await isPublic(id))
    return response(null, 404)

  const cacheKey = new Request(new URL(`/_gallery-byte-cache/${key}`, origin))
  const hit = await cache?.match(cacheKey).catch(() => undefined)
  if (hit?.ok && hit.body && hit.headers.get('Content-Type') === 'image/webp')
    return response(hit.body)

  const image = await getImage(key)
  if (!image || image.type !== 'image/webp' || image.size < 20 || image.size > GALLERY_MAX_BYTES[width])
    return response(null, 404)

  if (cache) {
    await cache.put(cacheKey, new Response(image, {
      headers: { ...imageHeaders, 'Cache-Control': 'public, max-age=3600' },
    })).catch(() => {})
  }
  return response(image.stream())
}
