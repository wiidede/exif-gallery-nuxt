import { blob } from '@nuxthub/blob'
import { z } from 'zod'
import { isGalleryDerivativePath } from '~~/shared/utils/gallery-derivatives'

export default eventHandler(async (event) => {
  const { pathname } = await getValidatedRouterParams(event, z.object({
    pathname: z.string().min(1),
  }).parse)

  if (isGalleryDerivativePath(pathname)) {
    setHeader(event, 'Cache-Control', 'no-store')
    throw createError({ statusCode: 404 })
  }

  return blob.serve(event, pathname)
})
