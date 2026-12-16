import { and, asc, count, eq, isNull } from 'drizzle-orm'
import { setGalleryPhotosCacheHeaders } from '../../utils/cache'

const PUBLIC_ORIGIN = 'https://myshots.cigatang.xyz'
type AlbumRow = typeof schema.album.$inferSelect
type PhotoRow = typeof schema.photo.$inferSelect
interface SerializedAlbum {
  id: string
  slug: string
  title: string
  subhead: string | null
  description: string | null
  location: string | null
  photoCount: number
  durationDays: number | null
  distanceKm: number | null
  sortOrder: number
  albums: SerializedAlbum[]
  cover: ReturnType<typeof photoCover>
}

export default eventHandler(async (event) => {
  setGalleryPhotosCacheHeaders(event)
  const query = getQuery(event)
  const limit = Math.min(Math.max(Number(query.limit) || 100, 1), 200)
  const roots = await db.select({ album: schema.album })
    .from(schema.album)
    .where(and(eq(schema.album.isPublic, true), isNull(schema.album.parentId)))
    .orderBy(asc(schema.album.sortOrder), asc(schema.album.title))
    .limit(limit)

  const data = []
  for (const { album: root } of roots) {
    const children = query.include === 'none'
      ? []
      : (await db.select({ album: schema.album }).from(schema.album).where(and(eq(schema.album.parentId, root.id), eq(schema.album.isPublic, true))).orderBy(asc(schema.album.sortOrder), asc(schema.album.title)))
          .map((row: { album: AlbumRow }) => row.album)
    const serialized = await serializeAlbum(root, children)
    if (serialized.photoCount > 0 || serialized.albums.length > 0)
      data.push(serialized)
  }

  return { data, collections: data, meta: { total: data.length, hasMore: false, nextCursor: null } }
})

async function serializeAlbum(album: AlbumRow, children: AlbumRow[]): Promise<SerializedAlbum> {
  const photoRows = await db.select({ count: count() }).from(schema.albumPhoto).innerJoin(schema.photo, eq(schema.albumPhoto.photoId, schema.photo.id)).where(and(eq(schema.albumPhoto.albumId, album.id), eq(schema.photo.hidden, false)))
  const childData = []
  for (const child of children) childData.push(await serializeAlbum(child, []))
  const cover = album.coverPhotoId
    ? await db.query.photo.findFirst({ where: and(eq(schema.photo.id, album.coverPhotoId), eq(schema.photo.hidden, false)) })
    : await db.select({ photo: schema.photo }).from(schema.albumPhoto).innerJoin(schema.photo, eq(schema.albumPhoto.photoId, schema.photo.id)).where(and(eq(schema.albumPhoto.albumId, album.id), eq(schema.photo.hidden, false))).orderBy(asc(schema.albumPhoto.sortOrder)).limit(1).then((rows: Array<{ photo: PhotoRow }>) => rows[0]?.photo)
  return {
    id: album.id,
    slug: album.slug,
    title: album.title,
    subhead: album.subhead,
    description: album.description,
    location: album.locationName,
    photoCount: Number(photoRows[0]?.count || 0),
    durationDays: album.durationDays,
    distanceKm: album.distanceKm,
    sortOrder: album.sortOrder,
    albums: childData,
    cover: cover ? photoCover(cover) : null,
  }
}

function photoCover(photo: typeof schema.photo.$inferSelect) {
  const path = photo.thumbnail || photo.webp || photo.avif || photo.jpeg
  if (!path)
    return null
  const url = `${PUBLIC_ORIGIN}/photos/${path}`
  const aspectRatio = photo.aspectRatio || 1.5
  return { id: photo.id, title: photo.title, url, aspectRatio, src: { large: { url, width: 1200, height: Math.round(1200 / aspectRatio) } } }
}
