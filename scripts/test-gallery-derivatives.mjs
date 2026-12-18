import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { registerHooks } from 'node:module'

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('~~/'))
      return next(new URL(`../${specifier.slice(3)}.ts`, import.meta.url).href, context)
    return next(specifier, context)
  },
})

const { getGalleryDerivativeFit, getGalleryDerivativeKey, isGalleryDerivativePath, isGalleryWebp } = await import('../shared/utils/gallery-derivatives.ts')
const { galleryDerivativeResponse, galleryDetailManifestResponse } = await import('../server/utils/gallery-derivative-response.ts')
const realOnePixel = Buffer.from('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoCAAIAAgA0JaQAA3AA/uuEAAA=', 'base64')
assert.equal(isGalleryWebp(realOnePixel, 480), true)
assert.equal(isGalleryWebp(realOnePixel.subarray(0, 23), 480), false)
const withMetadata = Buffer.concat([realOnePixel, Buffer.from([69, 88, 73, 70, 2, 0, 0, 0, 1, 2])])
withMetadata.writeUInt32LE(withMetadata.length - 8, 4)
assert.equal(isGalleryWebp(withMetadata, 480), false)
const tooWide = Buffer.from(realOnePixel)
tooWide.writeUInt16LE(481, 26)
assert.equal(isGalleryWebp(tooWide, 480), false)
assert.equal(getGalleryDerivativeKey('abc_01', 960), 'gallery-derivatives-v1/abc_01/960.webp')
assert.equal(getGalleryDerivativeKey('../x', 960), null)
assert.equal(getGalleryDerivativeKey('abc', '0960'), null)
assert.equal(isGalleryDerivativePath('gallery-derivatives-v1%252Fabc%2F960.webp'), true)
assert.equal(isGalleryDerivativePath('Image-abc-jpeg.jpg'), false)

let visible = true
let stored = new Blob([realOnePixel], { type: 'image/webp' })
let gets = 0
let checks = 0
const contents = new Map()
const input = {
  id: 'abc_01',
  variant: '480.webp',
  origin: 'https://gallery.invalid',
  isPublic: async () => {
    checks++
    return visible
  },
  getImage: async () => {
    gets++
    return stored
  },
  cache: {
    match: async request => contents.get(request.url)?.clone(),
    put: async (request, response) => { contents.set(request.url, response) },
  },
}
for (let i = 0; i < 2; i++) {
  const res = await galleryDerivativeResponse(input)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('Content-Type'), 'image/webp')
  assert.equal(res.headers.get('Cache-Control'), 'no-store')
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), realOnePixel)
}
assert.equal(gets, 1)
assert.equal(checks, 2)
visible = false
const denied = await galleryDerivativeResponse(input)
assert.equal(denied.status, 404)
assert.equal(denied.headers.get('Location'), null)
assert.equal(denied.headers.get('Cache-Control'), 'no-store')
assert.equal(gets, 1)
visible = true
stored = null
assert.equal((await galleryDerivativeResponse({ ...input, variant: '960.webp' })).status, 404)
assert.equal((await galleryDerivativeResponse({ ...input, variant: '768.webp' })).status, 404)
assert.equal(contents.size, 1)
stored = new Blob([realOnePixel], { type: 'image/webp' })
for (const width of [1600, 2048, 2560, 3200]) {
  const hd = { ...input, variant: `${width}.webp` }
  assert.equal(getGalleryDerivativeKey('abc_01', width), `gallery-derivatives-v1/abc_01/${width}.webp`)
  assert.equal((await galleryDerivativeResponse(hd)).status, 200)
  visible = false
  assert.equal((await galleryDerivativeResponse(hd)).status, 404)
  visible = true
}
assert.equal((await galleryDerivativeResponse({ ...input, variant: '02048.webp' })).status, 404)
console.log('Derivative encoding bounds, fixed keys, no redirects, revocation on a warm edge cache, and missing variants passed.')

const frame = Buffer.from(realOnePixel)
frame.writeUInt16LE(3200, 26)
assert.equal(isGalleryWebp(frame, 3200), true)
assert.equal(isGalleryWebp(realOnePixel, 3200), false)
assert.equal(isGalleryWebp(frame, 2560), false)
let manifestRead = 0
const manifest = {
  ...input,
  getManifest: async key => {
    assert.equal(key, 'gallery-derivatives-v1/abc_01/manifest.json')
    manifestRead++
    return new Blob([JSON.stringify({ widths: [3200, 1600, 1600, 10000, '2048'] })])
  },
}
const available = await galleryDetailManifestResponse(manifest)
assert.deepEqual(await available.json(), { widths: [1600, 3200] })
assert.equal(available.headers.get('Access-Control-Allow-Origin'), 'https://cigatang.xyz')
assert.deepEqual(await (await galleryDetailManifestResponse(manifest)).json(), { widths: [1600, 3200] })
assert.equal(manifestRead, 1)
visible = false
assert.equal((await galleryDetailManifestResponse(manifest)).status, 404)
assert.equal(manifestRead, 1)
visible = true
assert.equal((await galleryDetailManifestResponse({ ...manifest, cache: undefined, getManifest: async () => null })).status, 404)
assert.equal((await galleryDetailManifestResponse({ ...manifest, id: '../bad' })).status, 404)
console.log('Exact Retina widths, manifest CORS, warm revocation, and absent manifest passed.')

for (const width of [1600, 2048]) {
  const fit = getGalleryDerivativeFit(2250, 4000, width)
  assert.equal(Math.round(fit * 2250), width)
  assert.ok(Math.round(fit * 4000) <= 4096)
}
assert.ok(Math.round(getGalleryDerivativeFit(2250, 4000, 2560) * 2250) < 2560)
assert.ok(Math.round(getGalleryDerivativeFit(2700, 4800, 2560) * 2700) < 2560)
assert.equal(getGalleryDerivativeFit(800, 1200, 1600), 1)
console.log('9:16 portraits keep eligible HD widths; oversize variants do not upscale.')
