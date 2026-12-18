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

## Existing albums: Retina-only publication

1. Launch a private workspace with Pillow WebP support and curl. Prepare
   an isolated pilot using `--detail-only --photo-id <published-id>`; for
   a complete historical batch use `--detail-only --all-public`.
2. Run `python3 scripts/publish-gallery-detail.py /private/batch` (dry-run).
   Review plan byte and operation ceilings and verify actual available R2
   storage and Class A/B headroom in the account. The script cannot read quota.
3. For approved production writes, confirm the existing bucket is
   `shots-cigatang-xyz` and use its bucket-scoped R2 S3 write credentials
   via the standard AWS credential provider chain in a secure operator
   environment (recent boto3). Set `MYSHOTS_R2_ENDPOINT` to that account's
   HTTPS R2 S3 endpoint. Do not commit credentials, put them in command
   arguments, create production secrets/workflows, or enable public bucket
   access. Keep prepared files read-only during publication.
4. Test one approved ID first:
   `python3 scripts/publish-gallery-detail.py /private/batch --photo-id <published-id> --apply --quota-bytes <verified-bytes> --quota-class-a <verified-operations> --quota-class-b <verified-operations>`.
   The script refreshes the verified public catalog and checks each photo's
   visibility immediately ahead of writes. It accepts only exact-size
   metadata-free Retina inputs within the configured caps and writes only
   those derivatives, verifying each by reading back its exact bytes. It
   commits the per-photo marker last. Originals and 480/960 keys are untouched.
5. After backend deployment, verify protected public manifest and WebP URLs
   for the pilot at MyShots, then run the same command without the ID option
   after confirming full-batch quotas. Rerun to resume after a transient
   failure; already existing identical objects are verified and reused. A
   different existing object stops the run and is never overwritten. Resolve
   that conflict explicitly with an operator; do not force a replacement.
   After a second run or a retry, recompute available headroom. Separately
   confirm hide/revoke behavior and EN/ZH Retina viewer behavior.

A photo uploaded while hidden intentionally has no published Retina marker.
If it is later made public, run the targeted prepare and publish steps for
that photo. The viewer keeps its existing fallback until a verified marker
is present. Hiding an already prepared photo revokes access without removing
its private derivative bytes; deleting it cleans up bytes and marker.
