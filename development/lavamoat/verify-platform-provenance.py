#!/usr/bin/env python3
"""Independently rebuild reviewed build-tool hashes from npm release tarballs."""

import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
import hashlib
from http.client import IncompleteRead
import io
import json
from pathlib import Path, PurePosixPath
import tarfile
import time
from urllib.error import URLError
from urllib.parse import quote
from urllib.request import urlopen
from zipfile import ZipFile

REGISTRY = 'https://registry.npmjs.org/'
ROOT = Path(__file__).resolve().parents[2]
TABLE = ROOT / 'lavamoat/supply-chain/platform-binaries.json'
BLUETOOTH = '@stoprocent/bluetooth-hci-socket@npm:2.2.6'
INTEGRITIES = TABLE.with_name('platform-binaries-integrity.json')
DESKTOP = ROOT / 'apps/desktop/app/lavamoat/supply-chain/install-scripts.json'


def canonical_tree_bytes(files):
    # Match JavaScript's UTF-16 code-unit order for non-ASCII paths.
    entries = sorted(files.items(), key=lambda entry: entry[0].encode('utf-16-be'))
    return json.dumps(entries, ensure_ascii=False, separators=(',', ':')).encode()


def fetch_bytes(url, timeout, max_attempts=3):
    for attempt in range(1, max_attempts + 1):
        try:
            with urlopen(url, timeout=timeout) as response:
                return response.read()
        except (IncompleteRead, URLError, TimeoutError, OSError):
            if attempt >= max_attempts:
                raise
            time.sleep(attempt)


def fetch(locator):
    name, version = locator.rsplit('@npm:', 1)
    dist = json.loads(fetch_bytes(f'{REGISTRY}{quote(name, safe="@")}/{quote(version)}', timeout=30))['dist']
    if not dist['tarball'].startswith(REGISTRY):
        raise ValueError(f'Unexpected tarball source: {locator}')
    raw = fetch_bytes(dist['tarball'], timeout=60)
    integrity = 'sha512-' + base64.b64encode(hashlib.sha512(raw).digest()).decode()
    if integrity != dist['integrity']:
        raise ValueError(f'npm tarball integrity mismatch: {locator}')
    files = {}
    with tarfile.open(fileobj=io.BytesIO(raw)) as archive:
        for item in archive:
            if item.isdir():
                continue
            prefix, _, name = item.name.removeprefix('./').partition('/')
            if (prefix != 'package' or not name or not item.isfile()
                    or name in files or '..' in PurePosixPath(name).parts
                    or PurePosixPath(name).is_absolute()):
                raise ValueError(f'Unexpected archive member: {locator}: {item.name}')
            files[name] = hashlib.sha256(archive.extractfile(item).read()).hexdigest()
    data = canonical_tree_bytes(files)
    return locator, {'integrity': integrity, 'treeSha256': hashlib.sha256(data).hexdigest()}, files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--locators', type=Path, help='Print review data for a supplied list; does not edit policy')
    parser.add_argument('--desktop-zip', type=Path, help='Compare a fresh Yarn Bluetooth ZIP against the npm tarball')
    args = parser.parse_args()
    expected = {}
    if not args.locators:
        trees = json.loads(TABLE.read_text())
        integrities = json.loads(INTEGRITIES.read_text())
        if trees.keys() != integrities.keys():
            raise SystemExit('Build-tool digest and provenance locators differ')
        expected = {locator: {'treeSha256': tree, 'integrity': integrities[locator]}
                    for locator, tree in trees.items()}
    locators = args.locators.read_text().splitlines() if args.locators else [*expected, BLUETOOTH]
    with ThreadPoolExecutor(max_workers=12) as pool:
        reviewed = {}
        for locator, record, files in pool.map(fetch, locators):
            if not args.locators and locator == BLUETOOTH:
                entry = next(entry for entry in json.loads(DESKTOP.read_text())['packages']
                             if entry['resolution'] == locator)
                if files != entry['fileHashes'] or record['integrity'] != entry['npmIntegrity']:
                    raise ValueError(f'Desktop source hash mismatch: {locator}')
                if args.desktop_zip:
                    if hashlib.sha512(args.desktop_zip.read_bytes()).hexdigest() != entry['archiveSha512']:
                        raise ValueError('Desktop Yarn ZIP SHA-512 differs')
                    prefix = 'node_modules/@stoprocent/bluetooth-hci-socket/'
                    with ZipFile(args.desktop_zip) as archive:
                        archive_files = {
                            item.filename.removeprefix(prefix): hashlib.sha256(archive.read(item)).hexdigest()
                            for item in archive.infolist() if not item.is_dir()
                        }
                    if archive_files != files:
                        raise ValueError('Desktop Yarn ZIP files differ from the verified npm tarball')
            elif locator != BLUETOOTH:
                reviewed[locator] = record
    if args.locators:
        print(json.dumps(reviewed, indent=2, sort_keys=True))
    elif reviewed != expected:
        raise SystemExit('Reviewed npm integrity or package tree digest differs')
    else:
        print(f'Verified {len(reviewed)} build-tool tarballs and Desktop Bluetooth source files')


if __name__ == '__main__':
    main()
