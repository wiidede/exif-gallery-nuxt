import { blob } from '@nuxthub/blob'
import { db } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { galleryDerivativeResponse } from '../../../utils/gallery-derivative-response'

export default eventHandler(event => galleryDerivativeResponse({
  id: getRouterParam(event, 'id') ?? '',
  variant: getRouterParam(event, 'variant') ?? '',
  origin: getRequestURL(event).origin,
  cache: typeof caches === 'undefined' ? undefined : (caches as CacheStorage & { default?: Cache }).default,
  isPublic: async (id) => {
    const photo = await db.query.photo.findFirst({
      where: eq(schema.photo.id, id),
      columns: { hidden: true },
    })
    return photo?.hidden === false
  },
  getImage: key => blob.get(key),
}))
