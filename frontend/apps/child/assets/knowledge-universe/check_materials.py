"""Verify exported GLB materials carry a real base colour.

Procedural Blender shader nodes (noise/HSV) are not exported to glTF, so a
material whose Base Color input is linked exports with neither a texture nor a
`baseColorFactor` and renders pure white at runtime. This check reads the GLB
JSON chunk directly (no Blender needed) and fails on any such material.

Run from the repository root:
    python3 frontend/apps/child/assets/knowledge-universe/check_materials.py
"""
import json
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'public', 'models', 'knowledge-universe')
FILES = ['planet-decor.glb', 'island-landmarks.glb', 'stage-stations.glb', 'landmark-kit.glb']


def materials(path):
    with open(path, 'rb') as handle:
        magic, _version, _length = struct.unpack('<III', handle.read(12))
        if magic != 0x46546C67:
            raise ValueError(f'{path} is not a GLB')
        chunk_length, chunk_type = struct.unpack('<II', handle.read(8))
        if chunk_type != 0x4E4F534A:
            raise ValueError(f'{path} has no JSON chunk')
        return json.loads(handle.read(chunk_length)).get('materials', [])


def main():
    failed = False
    for name in FILES:
        path = os.path.normpath(os.path.join(OUT, name))
        entries = materials(path)
        uncoloured = []
        for material in entries:
            pbr = material.get('pbrMetallicRoughness', {})
            has_texture = 'baseColorTexture' in pbr
            has_factor = 'baseColorFactor' in pbr
            if not has_texture and not has_factor:
                uncoloured.append(material.get('name', '?'))
        print(f'MATERIALS {name}: total={len(entries)} uncoloured={len(uncoloured)}')
        if uncoloured:
            failed = True
            print('  UNCOLOURED', ', '.join(uncoloured))
    print('MATERIAL_CHECK', 'FAIL' if failed else 'PASS')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
