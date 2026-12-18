#!/usr/bin/env python3
"""Prepare private, upload-ready WebP files for the live portfolio pilot. No remote writes."""

import argparse
import concurrent.futures
import json
import re
import subprocess
import tempfile
from html.parser import HTMLParser
from io import BytesIO
from pathlib import Path

PORTFOLIO = 'https://cigatang.xyz'
MYSHOTS = 'https://myshots.cigatang.xyz'
PREFIX = 'gallery-derivatives-v1'
WIDTHS = {480: 80_000, 960: 160_000}
DETAIL_WIDTHS = {1600: 350_000, 2048: 550_000, 2560: 800_000, 3200: 1_150_000}
ID = re.compile(r'^[a-zA-Z0-9_-]{1,48}$')
NAME = r'Image-[a-zA-Z0-9_-]{1,48}-(?:jpeg\.jpg|avif\.avif|webp\.webp)'
PHOTO = re.compile(r'/api/photos/image\?name=(' + NAME + r')(?=&)')


class GalleryPage(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.images, self.chapters = set(), set()
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'img':
            self.images.update(PHOTO.findall(attrs.get('src', '')))
            self.images.update(PHOTO.findall(attrs.get('srcset', '')))
        if tag == 'a':
            url = attrs.get('href', '')
            if re.fullmatch(r'/zh/gallery/g318-(?:prologue|epilogue|day-\d{2})', url):
                self.chapters.add(url)


def fetch(url, target=None):
    args = ['curl', '-fsS', '--proto', '=https', '--retry', '2', '--max-time', '180',
            '--max-filesize', '60000000', url]
    if target is not None:
        args += ['-o', str(target)]
    return subprocess.check_output(args)


def public_catalog():
    keys = {}
    for offset in range(0, 4000, 400):
        page = json.loads(fetch(f'{MYSHOTS}/api/photos?limit=400&offset={offset}'))
        rows = page['data']
        for row in rows:
            photo_id = row.get('id')
            if row.get('hidden') is not False or not isinstance(photo_id, str) or not ID.fullmatch(photo_id):
                continue
            for fmt in ('webp', 'avif', 'jpeg'):
                name = row.get(fmt)
                if isinstance(name, str) and re.fullmatch(NAME, name):
                    keys[name] = photo_id
        if page.get('hasMore') is False:
            return keys
        if len(rows) != 400 or page.get('hasMore') is not True:
            raise RuntimeError('Incomplete MyShots catalog')
    raise RuntimeError('Catalog is larger than the pilot safety limit')


def prepare(name, photo_id, output, temp, widths):
    path = temp / name
    fetch(f'{MYSHOTS}/photos/{name}', path)
    stats = {'originalBytes': path.stat().st_size, 'variants': {}}
    target = output / PREFIX / photo_id
    target.mkdir(parents=True, mode=0o700)
    from PIL import Image, ImageOps
    with Image.open(path) as source:
        original = ImageOps.exif_transpose(source).convert('RGB')
    original.info.clear()
    for width, budget in widths.items():
        file = target / f'{width}.webp'
        for scale in (1, 0.85, 0.7, 0.5):
            image = original.copy()
            image.thumbnail((int(width * scale), int(width * 1.7 * scale)), Image.Resampling.LANCZOS)
            for quality in (80, 72, 64, 54, 44):
                image.save(file, 'WEBP', quality=quality, method=4)
                if file.stat().st_size <= budget:
                    break
            if file.stat().st_size <= budget:
                break
        with Image.open(file) as check:
            check.load()
            w, h = check.size
            if check.format != 'WEBP' or w > width or h > 4096 or check.getexif() or file.stat().st_size > budget:
                raise RuntimeError('Invalid WebP output')
        stats['variants'][str(width)] = {'width': int(w), 'height': int(h), 'bytes': file.stat().st_size}
    path.unlink()
    return photo_id, stats


def encode_detail(original, width, budget):
    from PIL import Image
    height = max(1, round(original.height * width / original.width))
    if original.width < width or height > 4096:
        return None, 'source-width' if original.width < width else 'height-limit'
    image = original.resize((width, height), Image.Resampling.LANCZOS)
    for quality in (83, 77, 71, 65, 59, 53, 47, 41):
        buffer = BytesIO()
        image.save(buffer, 'WEBP', quality=quality, method=4)
        size = buffer.tell()
        if size <= budget:
            break
    else:
        return None, 'byte-cap'
    with Image.open(buffer) as check:
        check.load()
        if (check.format != 'WEBP' or check.size != (width, height) or check.getexif() or
                check.info.get('xmp') or check.info.get('icc_profile')):
            raise RuntimeError('Invalid detail WebP output')
    return buffer.getvalue(), {'width': width, 'height': height, 'bytes': size}


def prepare_detail(name, photo_id, output, temp, widths):
    # Originals are read from the verified public catalog and never staged with output.
    path = temp / name
    from PIL import Image, ImageOps
    try:
        fetch(f'{MYSHOTS}/photos/{name}', path)
        with Image.open(path) as source:
            original = ImageOps.exif_transpose(source).convert('RGB')
        original.info.clear()
        stats = {'originalBytes': path.stat().st_size, 'sourceWidth': original.width,
                 'sourceHeight': original.height, 'variants': {}, 'skipped': {}}
        target = output / PREFIX / photo_id
        for width, budget in widths.items():
            data, metadata = encode_detail(original, width, budget)
            if data is None:
                stats['skipped'][str(width)] = metadata
                continue
            target.mkdir(parents=True, mode=0o700, exist_ok=True)
            (target / f'{width}.webp').write_bytes(data)
            stats['variants'][str(width)] = metadata
        # Publish this private R2 marker last, only after all listed variants.
        if stats['variants']:
            (target / 'manifest.json').write_text(json.dumps({'widths': sorted(map(int, stats['variants']))}) + '\n')
        return photo_id, stats
    finally:
        path.unlink(missing_ok=True)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--output', type=Path, required=True, help='New private output directory; never put it in Git')
    cli.add_argument('--g318-chapters', action='store_true', help='Also traverse all 23 published G318 chapter pages')
    cli.add_argument('--all-public', action='store_true', help='Prepare every verified public photo, including older uploads')
    cli.add_argument('--detail-only', action='store_true', help='Generate exact 1600/2048/2560/3200 WebP when supported; leave grid variants alone')
    cli.add_argument('--photo-id', action='append', help='Prepare only this verified public ID; repeat for more than one')
    args = cli.parse_args()
    widths = DETAIL_WIDTHS if args.detail_only else WIDTHS

    if args.photo_id:
        if args.all_public or args.g318_chapters:
            cli.error('--photo-id cannot be combined with either collection option')
        by_id = {}
        for name, pid in public_catalog().items():
            if pid in args.photo_id:
                by_id.setdefault(pid, name)
        if set(by_id) != set(args.photo_id):
            raise RuntimeError('One or more requested IDs are not in the public catalog')
        return generate(args.output, by_id, widths)

    if args.all_public:
        keys = public_catalog()
        by_id = {}
        for name, photo_id in keys.items():
            by_id.setdefault(photo_id, name)
        if not by_id:
            raise RuntimeError('No public photos')
        return generate(args.output, by_id, widths)

    pages = [GalleryPage(fetch(PORTFOLIO + path).decode()) for path in ('/zh/gallery', '/zh/gallery/g318')]
    if args.g318_chapters:
        chapter_urls = pages[1].chapters
        if len(chapter_urls) != 23:
            raise RuntimeError('Expected 23 published G318 chapters')
        for url in sorted(chapter_urls):
            pages.append(GalleryPage(fetch(PORTFOLIO + url).decode()))

    names = set.union(*(page.images for page in pages))
    keys = public_catalog()
    if not names or names - keys.keys():
        raise RuntimeError('One or more page images are no longer in the verified public catalog')
    by_id = {keys[name]: name for name in sorted(names)}
    if len(by_id) > 250:
        raise RuntimeError('Too many photos for the pilot')
    generate(args.output, by_id, widths)


def generate(output, by_id, widths):
    output.mkdir(mode=0o700)
    results = {}
    prepare_variant = prepare_detail if widths == DETAIL_WIDTHS else prepare
    with tempfile.TemporaryDirectory(prefix='gallery-originals-') as temp, concurrent.futures.ThreadPoolExecutor(6) as pool:
        jobs = [pool.submit(prepare_variant, name, pid, output, Path(temp), widths) for pid, name in by_id.items()]
        for job in concurrent.futures.as_completed(jobs):
            try:
                pid, stats = job.result()
                results[pid] = stats
                if len(results) % 25 == 0:
                    print(len(results), 'prepared', flush=True)
            except Exception as error:
                print(type(error).__name__, flush=True)
    if len(results) != len(by_id):
        raise RuntimeError(f'Incomplete coverage: {len(results)}/{len(by_id)}')
    (output / 'manifest.json').write_text(json.dumps(results, indent=2) + '\n')
    print(f'{len(results)} photos, {sum(len(p["variants"]) for p in results.values())} variants, '
          f'{sum(v["bytes"] for p in results.values() for v in p["variants"].values()):,} derivative bytes.')
    print('Prepared only. No Cloudflare or original changes.')


if __name__ == '__main__':
    main()
