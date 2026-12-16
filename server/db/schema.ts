import { sql } from 'drizzle-orm'
import { index, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { createCuid } from '../utils/utils'

export const photo = sqliteTable('photos', {
  id: text('id').primaryKey().$defaultFn(() => createCuid(8)),
  // fileInfo
  fileName: text('file_name').notNull(),
  fileModified: integer('file_modified', { mode: 'timestamp' }),
  // R2
  jpeg: text('jpeg'),
  webp: text('webp'),
  avif: text('avif'),
  thumbnail: text('thumbnail'),
  // desc
  title: text('title'),
  caption: text('caption'),
  semanticDescription: text('semantic_description'),
  tags: text('tags'),
  // exif info
  make: text('make'),
  model: text('model'),
  focalLength: real('focal_length'),
  focalLengthIn35mmFormat: real('focal_length_in_35mm_format'),
  lensMake: text('lens_make'),
  lensModel: text('lens_model'),
  fNumber: real('f_number'),
  iso: integer('iso'),
  exposureTime: real('exposure_time'),
  exposureCompensation: real('exposure_compensation'),
  locationName: text('location_name'),
  latitude: real('latitude'),
  longitude: real('longitude'),
  takenAt: integer('taken_at', { mode: 'timestamp' }),
  // photo info
  aspectRatio: real('aspect_ratio'),
  // photo config
  priorityOrder: real('priority_order'),
  // hidden 字段暂保留以兼容历史数据，但图库查询不再使用隐藏功能
  hidden: integer('hidden', { mode: 'boolean' }).default(false),
  // sql default
  updatedAt: integer('updated_at', { mode: 'timestamp' }).default(sql`CURRENT_TIMESTAMP`),
  createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`CURRENT_TIMESTAMP`),
}, table => [
  index('idx_photos_taken_at').on(table.takenAt),
  index('idx_photos_created_at').on(table.createdAt),
  index('idx_photos_priority_order').on(table.priorityOrder),
])

// New tag table for storing unique tags
export const tag = sqliteTable('tags', {
  id: text('id').primaryKey().$defaultFn(() => createCuid(8)),
  name: text('name').notNull().unique(),
  photoCount: integer('photo_count').notNull().default(0),
  createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`CURRENT_TIMESTAMP`),
}, table => [
  index('idx_tags_photo_count').on(table.photoCount),
])

// Junction table for many-to-many relationship between photos and tags
export const photoTag = sqliteTable('photo_tags', {
  photoId: text('photo_id')
    .notNull()
    .references(() => photo.id, { onDelete: 'cascade' }),
  tagId: text('tag_id')
    .notNull()
    .references(() => tag.id, { onDelete: 'cascade' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`CURRENT_TIMESTAMP`),
}, table => [
  primaryKey({ columns: [table.photoId, table.tagId] }),
  index('idx_photo_tags_photo_id').on(table.photoId),
  index('idx_photo_tags_tag_id_photo_id').on(table.tagId, table.photoId),
])

export const album = sqliteTable('albums', {
  id: text('id').primaryKey().$defaultFn(() => createCuid(8)),
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  subhead: text('subhead'),
  description: text('description'),
  locationName: text('location_name'),
  parentId: text('parent_id'),
  sortOrder: integer('sort_order').notNull().default(0),
  coverPhotoId: text('cover_photo_id'),
  durationDays: integer('duration_days'),
  distanceKm: real('distance_km'),
  isPublic: integer('is_public', { mode: 'boolean' }).notNull().default(true),
  createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`CURRENT_TIMESTAMP`),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).default(sql`CURRENT_TIMESTAMP`),
}, table => [
  index('idx_albums_parent_id').on(table.parentId),
  index('idx_albums_public_order').on(table.isPublic, table.sortOrder),
])

export const albumPhoto = sqliteTable('album_photos', {
  albumId: text('album_id').notNull().references(() => album.id, { onDelete: 'cascade' }),
  photoId: text('photo_id').notNull().references(() => photo.id, { onDelete: 'cascade' }),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`CURRENT_TIMESTAMP`),
}, table => [
  primaryKey({ columns: [table.albumId, table.photoId] }),
  index('idx_album_photos_album_order').on(table.albumId, table.sortOrder),
  index('idx_album_photos_photo_id').on(table.photoId),
])
