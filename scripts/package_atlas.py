"""Build and verify an offline atlas ZIP with index.html at the archive root."""
import argparse
from hashlib import sha256
from pathlib import Path
from tempfile import NamedTemporaryFile
from time import gmtime
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


def package(site, output, baseline=None):
    files = {p.relative_to(site).as_posix(): p for p in site.rglob('*')
             if p.is_file() and not any(s.startswith('.') or s == '__pycache__' for s in p.relative_to(site).parts)}
    if 'index.html' not in files:
        raise ValueError(f'No index.html in {site}')
    stamp = gmtime(max(p.stat().st_mtime for p in files.values()))[:3] + (0, 0, 0)
    if baseline:
        with ZipFile(baseline) as original:
            names = [n for n in original.namelist() if not n.endswith('/')]
            missing = sorted(set(names) - files.keys())
            if missing:
                raise ValueError(f'Missing baseline paths: {missing}')
            identical = sum(original.read(n) == files[n].read_bytes() for n in names)
            print(f'Baseline: {len(names)} paths retained, {identical} byte-identical, {len(names) - identical} updated.')
    output.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=output.parent, delete=False) as temp:
        tmp = Path(temp.name)
    try:
        with ZipFile(tmp, 'w') as out:
            for name, source in sorted(files.items()):
                info = ZipInfo(name, stamp)
                info.external_attr = 0o100644 << 16
                out.writestr(info, source.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)
        with ZipFile(tmp) as out:
            assert sorted(out.namelist()) == sorted(files) and out.testzip() is None
            for name, source in files.items():
                assert out.read(name) == source.read_bytes(), name
        tmp.chmod(0o644)
        tmp.replace(output)
    finally:
        tmp.unlink(missing_ok=True)
    print(f'{len(files)} files, {output.stat().st_size} bytes, SHA-256 {sha256(output.read_bytes()).hexdigest()}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--baseline', type=Path)
    parser.add_argument('--site', type=Path, default=Path(__file__).resolve().parents[1]/'dist')
    args = parser.parse_args()
    package(args.site, args.output, args.baseline)
