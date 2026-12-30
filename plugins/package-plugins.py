#!/usr/bin/env python3
import json, os, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
EXAMPLES = ROOT / 'examples'
DIST = ROOT / 'dist'
DIST.mkdir(exist_ok=True)

INCLUDE_EXT = {'.json', '.wasm', '.js', '.mjs', '.ts', '.png', '.presets', '.md', '.rs', '.c', '.h', '.go', '.cs', '.py', '.txt'}

def manifest_for(folder: Path):
    for p in folder.iterdir():
        if p.suffix.lower() == '.json' and 'presets' not in p.name.lower():
            try:
                data = json.loads(p.read_text(encoding='utf-8'))
                if isinstance(data, dict) and 'id' in data and 'name' in data:
                    return p, data
            except Exception:
                pass
    return None, None

def collect_files(folder: Path, manifest: dict):
    files = []
    # include manifest-referenced files first
    for key in ('wasm','module','icon','presets'):
        v = manifest.get(key)
        if isinstance(v, str):
            p = folder / v
            if p.exists(): files.append(p)
    # also include common sidecars and sources
    for p in folder.rglob('*'):
        if not p.is_file(): continue
        if p.name.startswith('.'): continue
        if p.suffix.lower() in INCLUDE_EXT or p.name.lower().endswith('.presets.json'):
            files.append(p)
    # unique, stable
    seen=set(); out=[]
    for p in files:
        rp=str(p.resolve())
        if rp in seen: continue
        seen.add(rp); out.append(p)
    return out

def package_folder(folder: Path):
    manifest_path, manifest = manifest_for(folder)
    if not manifest_path:
        return None
    plugin_id = manifest.get('id', folder.name).replace('/', '_')
    zip_name = f"{plugin_id}.funplugin.zip"
    out = DIST / zip_name
    files = collect_files(folder, manifest)
    # ensure manifest itself included
    if manifest_path not in files: files.insert(0, manifest_path)
    with zipfile.ZipFile(out, 'w', compression=zipfile.ZIP_DEFLATED) as z:
        for p in files:
            z.write(p, p.name)
    return out

def main():
    made = []
    for folder in sorted(EXAMPLES.iterdir()):
        if not folder.is_dir(): continue
        out = package_folder(folder)
        if out:
            made.append(out)
            print(f"packaged: {out.name}")
    print(f"total: {len(made)}")

if __name__ == '__main__':
    main()
