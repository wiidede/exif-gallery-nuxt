# Gallery derivative pilot

Run `python3 scripts/prepare-gallery-derivatives.py --output /private/path/pilot`
on a machine with curl and Pillow (with WebP support). Use `--all-public`
for all visible MyShots photos, independent of which tiles render on the server.
Compare the manifest IDs against a fresh public feed before uploading. For all G318 chapter photos, add
`--g318-chapters`. This is a read-only production crawl: it intersects SSR
image references with explicitly public MyShots rows, never stores API
metadata, auto-orients and strips EXIF, and prepares 480 / 960px WebP outputs.
Keep the output out of Git and do not share it as a public artifact.

The output mirrors the private R2 prefix `gallery-derivatives-v1/<photo-id>/<width>.webp`.
Use an approved, isolated preview bucket and matching D1 fixture before
production backfill. Write only this prefix, set the object content type to
`image/webp`, and do not overwrite the originals or open the R2 bucket to the
public. Treat existing derivative keys as immutable; a future encoding change
that replaces bytes must bump the prefix. A missing or failed conversion is a
404, never a redirect to the original. Browser/outer CDN responses use
`no-store`; the worker can reuse bytes from Cloudflare's internal cache **only
after** the current D1 visibility check. Confirm a warmed URL stops serving
after hiding or deleting its row. No migration or paid service is needed.

New admin uploads attempt to generate both assets from the original in the
browser, separately from the optional existing thumbnail/AI switches. Encoding
or storage errors leave the regular upload intact and surface a warning.
Deletion removes the derivative keys; the serving gate denies deleted rows
regardless of cleanup success.

Do not enable the portfolio's `NEXT_PUBLIC_GALLERY_PREGENERATED=1` on
production until real WebP coverage is verified on Gallery, all chapter views
and Photostream, production quota headroom is checked, and mobile cold-load
QA passes. The flag remains off in the draft.
