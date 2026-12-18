#!/usr/bin/env python3
"""Validate and publish a prepared Retina batch. Dry-run unless --apply is set."""
import argparse
import importlib.util
import json
import os
import re
from io import BytesIO
from pathlib import Path

from PIL import Image

BUCKET = 'shots-cigatang-xyz'
PREP = Path(__file__).with_name('prepare-gallery-derivatives.py')
spec = importlib.util.spec_from_file_location('prepare_derivatives', PREP)
prepare = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prepare)

def validate_webp(data, width, height):
    if len(data) > prepare.DETAIL_WIDTHS[width] or len(data) < 20:
        raise ValueError('WebP byte cap')
    # Match serving policy: one still WebP frame and no metadata chunks.
    if data[:4] != b'RIFF' or data[8:12] != b'WEBP' or int.from_bytes(data[4:8], 'little') != len(data) - 8:
        raise ValueError('WebP container')
    i, frames = 12, 0
    while i + 8 <= len(data):
        tag = data[i:i+4]
        size = int.from_bytes(data[i+4:i+8], 'little')
        if tag not in (b'VP8 ', b'VP8L', b'VP8X', b'ALPH'):
            raise ValueError('WebP metadata or unknown chunk')
        if tag == b'VP8X' and (i != 12 or size != 10 or data[i+8:i+9] not in (b'\x00', b'\x10')):
            raise ValueError('Extended WebP flags')
        frames += tag in (b'VP8 ', b'VP8L')
        i += 8 + size + (size & 1)
    if i != len(data) or frames != 1:
        raise ValueError('WebP frame count')
    with Image.open(BytesIO(data)) as image:
        if image.format != 'WEBP' or image.size != (width, height) or height < 1 or height > 4096:
            raise ValueError('WebP dimensions')
        image.load()

def regular(path):
    if path.is_symlink() or not path.is_file():
        raise ValueError(f'Expected a regular file: {path.name}')
    return path.read_bytes()

def plan(directory, public, only):
    rows = json.loads(regular(directory / 'manifest.json'))
    for pid, row in sorted(rows.items()):
        if only and pid not in only:
            continue
        if not prepare.ID.fullmatch(pid):
            raise ValueError('Invalid photo ID in batch')
        if pid not in public:
            print(pid, 'skipped: no longer in public feed')
            continue
        variants = row['variants']
        if not variants:
            continue
        folder = directory / prepare.PREFIX / pid
        if folder.is_symlink() or folder.parent.is_symlink():
            raise ValueError('Unexpected symlink')
        writes = []
        for name, meta in sorted(variants.items(), key=lambda pair: int(pair[0])):
            width, height = int(name), meta['height']
            if name != str(width) or width not in prepare.DETAIL_WIDTHS or row['sourceWidth'] < width or row['sourceHeight'] < height:
                raise ValueError(f'Ineligible or upscaled variant for {pid}')
            data = regular(folder / f'{width}.webp')
            if len(data) != meta['bytes'] or meta['width'] != width:
                raise ValueError(f'Batch record mismatch for {pid}')
            validate_webp(data, width, height)
            writes.append((f'{prepare.PREFIX}/{pid}/{width}.webp', data, 'image/webp'))
        widths = sorted(map(int, variants))
        if json.loads(regular(folder / 'manifest.json')) != {'widths': widths}:
            raise ValueError(f'Per-photo marker mismatch for {pid}')
        writes.append((f'{prepare.PREFIX}/{pid}/manifest.json', json.dumps({'widths': widths}, separators=(',', ':')).encode(), 'application/json'))
        yield pid, writes

def publish(s3, error_type, key, data, media):
    # No replacement even if another uploader races this operator job.
    try:
        s3.put_object(Bucket=BUCKET, Key=key, Body=data, ContentType=media, IfNoneMatch='*')
    except error_type as error:
        if error.response['ResponseMetadata']['HTTPStatusCode'] != 412:
            raise
    response = s3.get_object(Bucket=BUCKET, Key=key)
    with response['Body'] as body:
        if response['ContentType'] != media or body.read(len(data)+1) != data:
            raise RuntimeError(f'Conflicting bytes at {key}; existing object left untouched')

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('prepared', type=Path)
    parser.add_argument('--photo-id', action='append', default=[])
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--quota-bytes', type=int)
    parser.add_argument('--quota-class-a', type=int)
    parser.add_argument('--quota-class-b', type=int)
    args = parser.parse_args()
    public = set(prepare.public_catalog().values())
    approved = set(args.photo_id)
    found, n, size = set(), 0, 0
    for pid, writes in plan(args.prepared, public, approved):
        found.add(pid)
        n += len(writes)
        size += sum(len(data) for _, data, _ in writes)
    if approved - found:
        raise SystemExit('At least one requested ID is not eligible in this batch')
    print(f'{len(found)} public photos; up to {size} new bytes; reserve {n} Class A and {n} Class B operations per attempt', flush=True)
    if not n or not args.apply:
        return
    for value, minimum in ((args.quota_bytes, size), (args.quota_class_a, n), (args.quota_class_b, n)):
        if value is None or value < minimum:
            raise SystemExit('Explicit verified R2 headroom required; no writes made')
    endpoint = os.environ.get('MYSHOTS_R2_ENDPOINT', '')
    if not re.fullmatch(r'https://[a-f0-9]{32}\.r2\.cloudflarestorage\.com', endpoint):
        raise SystemExit('Set MYSHOTS_R2_ENDPOINT to the verified MyShots Cloudflare R2 account endpoint')
    import boto3
    from botocore.config import Config
    from botocore.exceptions import ClientError
    s3 = boto3.client('s3', region_name='auto', endpoint_url=endpoint,
                      config=Config(retries={'total_max_attempts': 1}, request_checksum_calculation='when_required'))
    remaining_bytes, remaining_operations = size, n
    for pid, writes in plan(args.prepared, public, found):
        if len(writes) > remaining_operations or sum(len(data) for _, data, _ in writes) > remaining_bytes:
            raise RuntimeError('Prepared files changed after validation; stopping')
        # Refresh individual visibility at write time; public serving also rechecks D1.
        detail = json.loads(prepare.fetch(f'{prepare.MYSHOTS}/api/photos/{pid}'))
        photo = detail.get('data', detail)
        if not isinstance(photo, dict) or photo.get('id') != pid or photo.get('hidden') is not False:
            raise RuntimeError(f'Public status could not be reconfirmed for {pid}; stopping')
        for key, data, media in writes:
            publish(s3, ClientError, key, data, media)
            remaining_bytes -= len(data)
            remaining_operations -= 1
        print(pid, 'verified', flush=True)

if __name__ == '__main__':
    main()
