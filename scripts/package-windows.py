"""Create separate Windows deployment and consistent SQLite backup archives on the host.
Run from any directory with Python 3 and Node.js 24 installed.
The private deployment archive contains .env and must remain local.
"""
import argparse
import json
import os
import pathlib
import sqlite3
import subprocess
import tempfile
import zipfile
import hashlib
import re
from datetime import datetime, timezone

ROOT = pathlib.Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser(description='Package Windows Docker deployment and optionally a SQLite backup')
parser.add_argument('--out', type=pathlib.Path, default=ROOT.parent / 'outputs')
parser.add_argument('--deploy-only', action='store_true', help='Do not copy the database or source artifacts')
args = parser.parse_args()
OUT = args.out.resolve()
OUT.mkdir(parents=True, exist_ok=True)
os.umask(0o077)
VERSION = json.loads((ROOT / "package.json").read_text())["version"]
if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", VERSION):
    raise RuntimeError("Invalid package version")
PREFIX = f"Prompt-Atlas-v{VERSION}"

def archive(name, items):
    dest = OUT / name
    tmp = dest.with_suffix('.zip.tmp')
    with zipfile.ZipFile(tmp, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=3) as z:
        for path, member in items:
            z.write(path, member)
    os.chmod(tmp, 0o600)
    with zipfile.ZipFile(tmp) as z:
        if z.testzip() is not None:
            raise RuntimeError('Archive verification failed')
    tmp.replace(dest)
    print(name, dest.stat().st_size, flush=True)

def files():
    for name in ['Dockerfile','compose.yaml','compose.local.yaml','compose.validation.yaml',
                 'compose.windows.yaml','.env.example','.dockerignore','.gitignore',
                 'package.json','README.md','start-windows.cmd','stop-windows.cmd','backup-windows.cmd','organize-ai-windows.cmd',
                 'package-lock.json','compose.postgres.yaml']:
        yield ROOT / name, name
    for folder in ['server','src','scripts','tests','benchmarks','docs']:
        for p in sorted((ROOT / folder).rglob('*')):
            if p.is_file() and not p.is_symlink() and not any(part.startswith('.') or part == '__pycache__' for part in p.relative_to(ROOT).parts):
                yield p, p.relative_to(ROOT).as_posix()

# Only allow explicit deployment files. Reject accidentally embedded local secrets.
env = ROOT / '.env'
config = env.read_text()
keys = [line.split('=',1)[1].strip().strip('"\'') for line in config.splitlines()
        if '=' in line and ('API_KEY=' in line or 'MCP_TOKEN=' in line)]
items = list(files())
for path, _ in items:
    raw = path.read_bytes()
    if any(len(key) >= 12 and key.encode() in raw for key in keys):
        raise RuntimeError(f'Local secret detected in public package: {path.name}')
archive(f'{PREFIX}-Windows-Deploy-NoKeys.zip', items)
archive(f'{PREFIX}-Windows-Deploy-Private.zip', items + [(env,'.env')])
if args.deploy_only:
    raise SystemExit(0)

# Use SQLite online backup API, not a direct copy of a live WAL database.
with tempfile.TemporaryDirectory(dir=OUT) as temp:
    snapshot = pathlib.Path(temp) / 'atlas.sqlite'
    command = """import {snapshot} from './scripts/import-collected.mjs';
await snapshot(process.argv[1],process.argv[2]);"""
    subprocess.run(['node','--input-type=module','-e',command,str(ROOT/'data/atlas.sqlite'),str(snapshot)],cwd=ROOT,check=True)
    db = sqlite3.connect(f'file:{snapshot}?mode=ro', uri=True)
    try:
        artifacts = set()
        for (generation,) in db.execute('select generation from prompts'):
            artifacts.update(json.loads(generation).get('source_artifacts',{}).values())
        count = db.execute('select count(*) from prompts').fetchone()[0]
        fragments = db.execute('select count(*) from fragments').fetchone()[0]
        images = db.execute('select count(*) from prompts where image is not null').fetchone()[0]
        assert db.execute('pragma quick_check').fetchone()[0] == 'ok'
    finally:
        db.close()
    backup = [(snapshot,'data/atlas.sqlite')]
    for member in sorted(artifacts):
        path = (ROOT / 'data' / member).resolve()
        if not path.is_relative_to(ROOT / 'data/import-sources') or not path.is_file():
            raise RuntimeError('Missing source artifact')
        backup.append((path, 'data/' + member))
    metadata = pathlib.Path(temp) / 'backup-manifest.json'
    metadata.write_text(json.dumps({'version':VERSION,'created_at_utc':datetime.now(timezone.utc).isoformat(),'prompts':count,'images':images,'fragments':fragments,'source_artifacts':len(artifacts)},indent=2))
    backup.append((metadata,'backup-manifest.json'))
    archive(f'{PREFIX}-Library-Backup.zip',backup)
