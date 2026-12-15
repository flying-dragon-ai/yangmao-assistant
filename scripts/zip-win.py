"""Package only the current build. No state, profiles, operational scripts or log files."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from hashlib import sha256
from tempfile import TemporaryDirectory

root = Path(__file__).resolve().parent.parent
name = '羊毛助手'
dest = root / 'release' / name
target = dest.with_name(name + '-Windows-x64.zip')
files = ['启动羊毛助手.exe', '停止羊毛助手.exe', '使用说明.txt', 'THIRD_PARTY.md',
         'runtime/node.exe', 'runtime/LICENSE', 'dist/server.cjs', 'dist/server.cjs.LEGAL.txt']
files.extend(p.relative_to(root).as_posix() for p in (root / 'dist/web').rglob('*') if p.is_file())
assert 'dist/web/index.html' in files
with TemporaryDirectory(dir=target.parent, prefix='.windows-package-') as work:
    candidate = Path(work) / target.name
    with ZipFile(candidate, 'w', ZIP_DEFLATED, compresslevel=6) as package:
        for folder in ('data', 'logs', 'backups'):
            package.writestr(f'{name}/{folder}/', b'')
        for file in files:
            src = dest / file
            if not src.resolve().is_relative_to(dest.resolve()):
                raise RuntimeError('Invalid path')
            package.write(src, f'{name}/{file}')

    with ZipFile(candidate) as package:
        assert package.testzip() is None
        assert all(p.is_dir() or p.filename.split('/', 2)[1] not in {'data', 'logs', 'backups'}
                   for p in package.infolist())
    checksum = sha256(candidate.read_bytes()).hexdigest()
    manifest = candidate.with_suffix('.zip.sha256')
    manifest.write_text(checksum + '  ' + target.name + '\n', encoding='utf-8')
    candidate.replace(target)
    manifest.replace(target.with_suffix('.zip.sha256'))
print(target, target.stat().st_size, checksum)
