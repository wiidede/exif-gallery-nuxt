import { blob } from '@nuxthub/blob'
import { db } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { galleryDerivativeResponse, galleryDetailManifestResponse } from '../../../utils/gallery-derivative-response'

async function isPublic(id: string) {
  const photo = await db.query.photo.findFirst({
    where: eq(schema.photo.id, id),
    columns: { hidden: true },
  })
  return photo?.hidden === false
}

export default eventHandler((event) => {
  const id = getRouterParam(event, 'id') ?? ''
  const variant = getRouterParam(event, 'variant') ?? ''
  const origin = getRequestURL(event).origin
  const cache = typeof caches === 'undefined' ? undefined : (caches as CacheStorage & { default?: Cache }).default
  if (variant === 'manifest.json') {
    return galleryDetailManifestResponse({ id, isPublic, getManifest: key => blob.get(key), origin, cache })
  }
  return galleryDerivativeResponse({
    id,
    variant,
    origin,
    cache,
    isPublic,
    getImage: key => blob.get(key),
  })
})
