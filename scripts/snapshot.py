#!/usr/bin/env python3
"""Create metadata-free snapshots from the exact reviewed subtree in HEAD."""
import argparse
import hashlib
import json
import os
import re
import runpy
import subprocess
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'dist'
INDEX = 'scripts/public-files.txt'
SENSITIVE = [
    rb'\b(?:gh[pousr]_|github_pat_|xox[bpar]-|sk-[A-Za-z_-]*|AKIA)[a-zA-Z0-9_-]{18,}',
    rb'-----BEGIN (?:[A-Z0-9 ]* )?PRIVATE KEY-----',
    rb'(?i)\b(?:password|api_?key|auth_?token)\s*[:=]\s*["\x27][^"\x27]{10,}',
    rb'(?i)\b(?:Apple Development|Developer ID Application|Apple Distribution):\s+\S+',
    rb'(?i)(?:^|[\s"\x27])/(?:Users|Volumes|home)/[^/\s$]+/',
    rb'(?i)https?://[^/\s:@]+:[^/\s@]+@',
]
TEXT = {'.js', '.cjs', '.html', '.css', '.txt', '.swift', '.json', '.md', '.py',
        '.sh', '.yaml', '.yml', '.plist', '.svg'}


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT)


def check_source(name, data):
    parts = name.split('/')
    path = Path(name)
    if not re.fullmatch(r'[\w./@-]+', name) or any(
        v in {'', '.', '..', 'dist', 'node_modules', 'DerivedData', 'generated', 'runtime', 'weights'}
        or v.endswith('.noindex') or (v.startswith('.') and v != '.gitignore') for v in parts
    ):
        raise SystemExit('Unexpected source path: ' + name)
    if path.suffix == '.png' and (name.startswith('apple/App/Assets.xcassets/') or name == 'web/assets/glasses.png'):
        if not data.startswith(b'\x89PNG\r\n\x1a\n') or any(block in data for block in (b'eXIf', b'iTXt', b'tEXt')):
            raise SystemExit('Review PNG or its metadata: ' + name)
    elif path.suffix == '.webp' and name in {'web/assets/cat.webp', 'web/assets/valley.webp'}:
        if not data.startswith(b'RIFF') or data[8:12] != b'WEBP' or any(k in data for k in (b'EXIF', b'XMP ')):
            raise SystemExit('Review WebP or its metadata: ' + name)
    elif path.suffix == '.woff2' and name.startswith('web/fonts/'):
        if not data.startswith(b'wOF2'):
            raise SystemExit('Unexpected font: ' + name)
    elif path.suffix in TEXT or name in {'LICENSE', 'cli/peelroom'} or path.name == '.gitignore':
        data.decode('utf-8')
        if b'\x00' in data or any(re.search(expr, data) for expr in SENSITIVE):
            raise SystemExit('Private material check failed: ' + name)
    else:
        raise SystemExit('Unreviewed file type: ' + name)


def source_files():
    if git('status', '--porcelain', '--untracked-files=normal', '--', '.'):
        raise SystemExit('Commit or move unreviewed files out of the project before packaging.')
    prefix = git('rev-parse', '--show-prefix').decode().strip().rstrip('/')
    tree = 'HEAD:' + prefix if prefix else 'HEAD'
    listing = git('ls-tree', '--full-tree', '-rz', tree)
    files = {}
    for entry in listing.split(b'\0'):
        if not entry:
            continue
        info, name = entry.decode().split('\t', 1)
        mode, kind, oid = info.split()
        if kind != 'blob' or mode not in ('100644', '100755'):
            raise SystemExit('Not an ordinary file: ' + name)
        data = git('cat-file', 'blob', oid)
        check_source(name, data)
        files[name] = data, int(mode, 8)
    approved = files[INDEX][0].decode().splitlines()
    if sorted(files) != sorted(approved):
        raise SystemExit('Review changes in ' + INDEX + ': ' +
                         ', '.join(sorted(set(files) ^ set(approved))))
    return files


def packs(files):
    # Use the committed installer's pins, not every file found in a staging folder.
    settings = runpy.run_path(str(ROOT / 'models/install.py'))
    verified = {}
    def add(folder, name, digest):
        key = 'web/providers/' + folder + '/' + name
        file = ROOT / key
        if file.resolve() != file or not file.is_file():
            raise SystemExit('Missing or redirected local asset: ' + key)
        data = file.read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise SystemExit('Local asset checksum failed: ' + key)
        verified[key] = data, 0o100644
    for name, digest in settings['RUNTIME'].items():
        add('runtime', name, digest)
    for name, (_, digest) in settings['NOTICES'].items():
        add('runtime', name, digest)
    for group in settings['PACKS'].values():
        for name in group:
            add('weights', name, settings['HASH'][name])
    verified['web/providers/runtime/PACKS.txt'] = files['models/NOTICES.md']
    manifest = {'version': settings['FORMAT'], 'packs': list(settings['PACKS'])}
    verified['web/providers/weights/installed.json'] = (json.dumps(manifest) + '\n').encode(), 0o100644
    return verified


def archive(name, files):
    target = OUT / name
    if target.is_symlink():
        raise SystemExit('Unexpected output symlink.')
    # Use fixed timestamps, no Git comments, filesystem attrs or creator names.
    with zipfile.ZipFile(target, 'w') as out:
        for key, (data, mode) in sorted(files.items()):
            item = zipfile.ZipInfo(key, (2026, 1, 1, 0, 0, 0))
            item.create_system = 3
            item.external_attr = mode << 16
            out.writestr(item, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)
    with zipfile.ZipFile(target) as z:
        if z.testzip() or len(z.namelist()) != len(files) or z.comment:
            raise SystemExit('Archive verification failed: ' + name)
    print(f'{name}: {len(files)} files, {target.stat().st_size:,} bytes')
    with target.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest() + '  ' + name + '\n'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--local-packs', action='store_true')
    args = parser.parse_args()
    os.chdir(ROOT)
    files = source_files()
    if OUT.is_symlink() or (OUT / 'SHA256SUMS').is_symlink():
        raise SystemExit('Unexpected output symlink.')
    OUT.mkdir(exist_ok=True)
    web = {k[4:]: v for k, v in files.items() if k.startswith('web/')}
    for name in ('LICENSE', 'models/NOTICES.md', 'offline/NOTICES.md'):
        web[name] = files[name]
    web['NOTICES.md'] = files['NOTICES.md'][0].replace(b'(web/fonts/', b'(fonts/'), 0o100644
    checks = archive('Peelroom-source.zip', {'Peelroom/' + k: v for k, v in files.items()})
    checks += archive('Peelroom-web.zip', web)
    if args.local_packs:
        local = {k: v for k, v in files.items() if k.startswith('web/') or k in
                 {'LICENSE', 'NOTICES.md', 'models/NOTICES.md', 'offline/NOTICES.md', 'scripts/serve.cjs'}}
        local.update(packs(files))
        local['START.txt'] = b'Run node scripts/serve.cjs here and open the local URL it prints.\n', 0o100644
        checks += archive('Peelroom-local-web.zip', local)
    (OUT / 'SHA256SUMS').write_text(checks, encoding='utf-8')
    print('Archives verified locally. Nothing uploaded.')


if __name__ == '__main__':
    main()
