"""Shrink the saleswoman model for phones and slow networks.

    python scripts/optimize-model.py <input.glb> <output.glb>

What it does (the look of the model does not change):
  * keeps only the face shapes the site animates (talk, blink, smile) and drops the
    ~180 other ARKit/viseme morph targets, which were most of the file;
  * drops animations (the site poses the model itself);
  * re-saves PNG textures that have no transparency as JPEG, and caps textures at 1024 px.
Needs Pillow (pip install pillow).
"""
import io
import json
import struct
import sys

from PIL import Image

KEEP_MORPHS = {'jawOpen', 'mouthOpen', 'eyeBlinkLeft', 'eyeBlinkRight', 'mouthSmileLeft', 'mouthSmileRight'}
MAX_TEX = 1024
COMP = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
NUM = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT2': 4, 'MAT3': 9, 'MAT4': 16}


def read_glb(path):
    b = open(path, 'rb').read()
    magic, _, _ = struct.unpack('<III', b[:12])
    assert magic == 0x46546C67, 'not a GLB file'
    off, js, binary = 12, None, b''
    while off < len(b):
        length, kind = struct.unpack('<II', b[off:off + 8])
        data = b[off + 8:off + 8 + length]
        if kind == 0x4E4F534A: js = json.loads(data)
        elif kind == 0x004E4942: binary = data
        off += 8 + length
    return js, binary


def write_glb(path, js, binary):
    j = json.dumps(js, separators=(',', ':')).encode()
    j += b' ' * (-len(j) % 4)
    binary += b'\0' * (-len(binary) % 4)
    total = 12 + 8 + len(j) + 8 + len(binary)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, total))
        f.write(struct.pack('<II', len(j), 0x4E4F534A)); f.write(j)
        f.write(struct.pack('<II', len(binary), 0x004E4942)); f.write(binary)


def shrink_image(data, mime):
    im = Image.open(io.BytesIO(data))
    im.load()
    scaled = max(im.size) > MAX_TEX
    if scaled:
        k = MAX_TEX / max(im.size)
        im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    has_alpha = im.mode in ('RGBA', 'LA') or (im.mode == 'P' and 'transparency' in im.info)
    if has_alpha:
        alpha = im.convert('RGBA').getchannel('A')
        has_alpha = alpha.getextrema()[0] < 255
    out = io.BytesIO()
    if mime == 'image/png' and has_alpha:
        im.save(out, 'PNG', optimize=True)
        new_mime = 'image/png'
    elif mime == 'image/png' or scaled:
        im.convert('RGB').save(out, 'JPEG', quality=86, optimize=True, progressive=False)
        new_mime = 'image/jpeg'
    else:
        return data, mime  # small JPEG: leave untouched
    new = out.getvalue()
    return (new, new_mime) if len(new) < len(data) else (data, mime)


def main(src, dst):
    js, binary = read_glb(src)
    before = len(binary)

    # 1. morph targets
    for mesh in js.get('meshes', []):
        names = (mesh.get('extras') or {}).get('targetNames')
        if not names: continue
        keep = [i for i, n in enumerate(names) if n in KEEP_MORPHS]
        for prim in mesh['primitives']:
            if 'targets' in prim: prim['targets'] = [prim['targets'][i] for i in keep]
            if not prim.get('targets'): prim.pop('targets', None)
        mesh['extras']['targetNames'] = [names[i] for i in keep]
        if 'weights' in mesh: mesh['weights'] = [mesh['weights'][i] for i in keep]
        if not keep:
            mesh.pop('weights', None); mesh['extras'].pop('targetNames', None)

    # 2. animations
    js.pop('animations', None)

    # 3. repack only the data still in use
    bvs, accs = js['bufferViews'], js['accessors']
    used = set()
    for mesh in js.get('meshes', []):
        for prim in mesh['primitives']:
            used.update(prim['attributes'].values())
            if 'indices' in prim: used.add(prim['indices'])
            for t in prim.get('targets', []): used.update(t.values())
    for skin in js.get('skins', []):
        if 'inverseBindMatrices' in skin: used.add(skin['inverseBindMatrices'])

    out, new_bvs = bytearray(), []

    def add_view(data, extra):
        while len(out) % 4: out.append(0)
        new_bvs.append({'buffer': 0, 'byteOffset': len(out), 'byteLength': len(data), **extra})
        out.extend(data)
        return len(new_bvs) - 1

    acc_map, new_accs = {}, []
    for i in sorted(used):
        a = dict(accs[i])
        if 'sparse' in a: raise SystemExit('sparse accessors are not supported')
        if 'bufferView' in a:
            bv = bvs[a['bufferView']]
            elem = COMP[a['componentType']] * NUM[a['type']]
            stride = bv.get('byteStride') or elem
            start = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
            length = (a['count'] - 1) * stride + elem
            extra = {k: bv[k] for k in ('byteStride', 'target') if k in bv}
            a['bufferView'] = add_view(binary[start:start + length], extra)
            a['byteOffset'] = 0
        acc_map[i] = len(new_accs); new_accs.append(a)

    saved_img = 0
    for img in js.get('images', []):
        if 'bufferView' not in img: continue
        bv = bvs[img['bufferView']]
        data = binary[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
        new, mime = shrink_image(data, img.get('mimeType', 'image/png'))
        saved_img += len(data) - len(new)
        img['mimeType'] = mime
        img['bufferView'] = add_view(new, {})

    for mesh in js.get('meshes', []):
        for prim in mesh['primitives']:
            prim['attributes'] = {k: acc_map[v] for k, v in prim['attributes'].items()}
            if 'indices' in prim: prim['indices'] = acc_map[prim['indices']]
            if 'targets' in prim: prim['targets'] = [{k: acc_map[v] for k, v in t.items()} for t in prim['targets']]
    for skin in js.get('skins', []):
        if 'inverseBindMatrices' in skin: skin['inverseBindMatrices'] = acc_map[skin['inverseBindMatrices']]

    js['accessors'], js['bufferViews'] = new_accs, new_bvs
    js['buffers'] = [{'byteLength': len(out) + (-len(out) % 4)}]
    write_glb(dst, js, bytes(out))
    print(f'{before / 1e6:.1f} MB -> {len(out) / 1e6:.1f} MB (textures saved {saved_img / 1e6:.1f} MB)')


if __name__ == '__main__':
    if len(sys.argv) != 3: raise SystemExit(__doc__)
    main(sys.argv[1], sys.argv[2])
