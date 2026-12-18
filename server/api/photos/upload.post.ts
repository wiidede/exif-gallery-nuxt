import type { Photo } from '~~/server/utils/drizzle'
import { blob } from '@nuxthub/blob'
import { db } from '@nuxthub/db'
import { GALLERY_MAX_BYTES, GALLERY_WIDTHS, galleryDetailWidths, getGalleryDerivativeKey, getGalleryDetailManifestKey, isGalleryWebp } from '~~/shared/utils/gallery-derivatives'
import { purgeGalleryCache } from '../../utils/cache'

interface UploadFile {
  file: File
  type: 'jpeg' | 'webp' | 'avif' | 'thumbnail'
}

export default eventHandler(async (event) => {
  await requireUserSession(event)

  const formData = await readFormData(event)
  const files: UploadFile[] = []

  const formats = ['jpeg', 'webp', 'avif', 'thumbnail'] as const
  formats.forEach((format) => {
    const file = formData.get(format)
    if (file instanceof File) {
      files.push({ file, type: format })
    }
  })

  if (files.length === 0) {
    throw createError({
      statusCode: 400,
      message: 'No File Received',
    })
  }

  const validFiles = files.filter(f => f.file.type?.startsWith('image/'))
  if (validFiles.length === 0) {
    throw createError({
      statusCode: 400,
      message: 'No Valid Image File Received',
    })
  }

  // Generate a unique ID for this upload group
  const uploadId = createCuid()

  interface UploadResultSuccess {
    success: true
    type: 'jpeg' | 'webp' | 'avif' | 'thumbnail'
    pathname: string
  }
  interface UploadResultError {
    success: false
    error: unknown
    fileName: string
  }

  let fileName = createCuid()
  const uploadResults = await Promise.allSettled<UploadResultSuccess | UploadResultError>(
    validFiles.map(async (file) => {
      try {
        const filename = file.file.name
        fileName = filename.substring(0, filename.lastIndexOf('.'))
        const extension = filename.substring(filename.lastIndexOf('.'))
        const pathname = `Image-${uploadId}-${file.type}${extension}`

        await blob.put(pathname, file.file)

        return {
          success: true,
          type: file.type,
          pathname,
        }
      }
      catch (error) {
        console.error(`Failed to upload ${file.file.name}:`, error)
        return { success: false, error, fileName: file.file.name }
      }
    }),
  )

  const successfulUploads = uploadResults
    .filter((result): result is PromiseFulfilledResult<UploadResultSuccess> => result.status === 'fulfilled' && result.value.success)
    .map(result => result.value)

  const galleryDerivatives: number[] = []
  if (successfulUploads.length > 0) {
    const fileEntry = successfulUploads.reduce<Partial<Photo>>((acc, upload) => {
      acc[upload.type] = upload.pathname
      return acc
    }, {})

    // Add metadata fields from form data
    const photoEntry: Partial<Photo> = {
      // File info
      fileModified: formData.get('fileModified') ? new Date(formData.get('fileModified')!.toString()) : new Date(),
      // Photos
      ...fileEntry,
      // Description
      title: formData.get('title')?.toString() || null,
      caption: formData.get('caption')?.toString() || null,
      semanticDescription: formData.get('semanticDescription')?.toString() || null,
      tags: formData.get('tags')?.toString() || null,
      // EXIF data
      make: formData.get('make')?.toString() || null,
      model: formData.get('model')?.toString() || null,
      focalLength: Number(formData.get('focalLength')) || null,
      focalLengthIn35mmFormat: Number(formData.get('focalLengthIn35mmFormat')) || null,
      lensMake: formData.get('lensMake')?.toString() || null,
      lensModel: formData.get('lensModel')?.toString() || null,
      fNumber: Number(formData.get('fNumber')) || null,
      iso: Number(formData.get('iso')) || null,
      exposureTime: Number(formData.get('exposureTime')) || null,
      exposureCompensation: Number(formData.get('exposureCompensation')) || null,
      locationName: formData.get('locationName')?.toString() || null,
      latitude: Number(formData.get('latitude')) || null,
      longitude: Number(formData.get('longitude')) || null,
      takenAt: formData.get('takenAt') ? new Date(formData.get('takenAt')!.toString()) : null,
      // Photo info
      aspectRatio: Number(formData.get('aspectRatio')) || 1.5,
      // Photo config
      priorityOrder: Number(formData.get('priorityOrder')) || null,
    }

    try {
      const newPhoto = await db.insert(schema.photo)
        .values({
          ...photoEntry,
          fileName,
        })
        .returning()

      if (!newPhoto.length) {
        throw new Error('Failed to insert photo')
      }

      const photoId = newPhoto[0]!.id
      if (newPhoto[0]!.hidden === false) {
        for (const width of GALLERY_WIDTHS) {
          const file = formData.get(`gallery${width}`)
          const key = getGalleryDerivativeKey(photoId, width)
          if (!key || !(file instanceof File) || file.type !== 'image/webp' || file.size > GALLERY_MAX_BYTES[width])
            continue
          try {
            if (!isGalleryWebp(new Uint8Array(await file.arrayBuffer()), width))
              continue
            await blob.put(key, file, { access: 'private', contentType: 'image/webp' })
            galleryDerivatives.push(width)
          }
          catch {
            // Unlike originals, these can be recreated after a transient write failure.
          }
        }
        const manifestKey = getGalleryDetailManifestKey(photoId)
        const widths = galleryDetailWidths(galleryDerivatives)
        if (manifestKey && widths.length) {
          try {
            const manifest = new Blob([JSON.stringify({ widths })], { type: 'application/json' })
            await blob.put(manifestKey, manifest, { access: 'private', contentType: 'application/json' })
          }
          catch { /* Without a committed marker the viewer uses standard images. */ }
        }
      }
      await processPhotoTags(photoId, photoEntry.tags)
      await purgeGalleryCache(event)
    }
    catch (error) {
      console.error('Failed to insert photo into database:', error)
      throw createError({
        statusCode: 500,
        message: 'Failed to save photo information',
      })
    }
  }

  const errors = [
    ...uploadResults
      .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
      .map(result => ({ fileName: 'Unknown', error: result.reason })),
    ...uploadResults
      .filter((result): result is PromiseFulfilledResult<{ success: false, fileName: string, error: unknown }> =>
        result.status === 'fulfilled' && !result.value.success)
      .map(result => ({ fileName: result.value.fileName, error: result.value.error })),
  ]

  return {
    success: successfulUploads.length > 0,
    uploaded: successfulUploads,
    galleryDerivatives,
    errors: errors.length > 0 ? errors : undefined,
  }
})
