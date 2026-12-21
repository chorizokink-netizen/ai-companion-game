#!/usr/bin/env python3
"""Restore the original 2K Rocketbox head maps without changing the model rig.

Requires Pillow and Khronos toktx 4.4.2 (TOKTX may supply its path).
Input 1 is the compact #129 public/avatars directory. Input 2 contains the
matching #77 GLBs (merge 8a10d72d4b48dd65c629ee8bee17662984a86fc3).
The output directory must be separate from both inputs.
"""
from argparse import ArgumentParser
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import os
import struct
import subprocess

from PIL import Image, ImageDraw, ImageFilter

SOURCE_SHA = {
    'mira': '721ffbeab0c437190f80ad79778919d9989c794c0f09bd9353ad4ed4b7f0bf66',
    'marko': '77884b010ec1f1cad86f4e634ccfa3d348dca291b106b9e66233bbcf16550207',
}
COMPACT_SHA = {
    'mira': '9f5459fdd5b4455b7d4a93306e19de126d2daef4be477346e7b48ea36b2faa7b',
    'marko': '7bd335562d700f42118237625b38395877f38839107f6adf8ac660aecc438720',
}
MAGIC = b'\xabKTX 20\xbb\r\n\x1a\n'


def parse(binary):
    magic, version, total, json_size, json_type = struct.unpack_from('<4sIII4s', binary)
    assert (magic, version, total, json_type) == (b'glTF', 2, len(binary), b'JSON')
    raw_size, raw_type = struct.unpack_from('<I4s', binary, 20 + json_size)
    assert raw_type == b'BIN\0' and 28 + json_size + raw_size == total
    return json.loads(binary[20:20 + json_size]), binary[28 + json_size:]


def align(length):
    return (length + 3) & ~3


def write_glb(doc, raw):
    assert len(raw) % 4 == 0
    data = json.dumps(doc, separators=(',', ':'), ensure_ascii=False).encode()
    data += b' ' * (align(len(data)) - len(data))
    return (struct.pack('<4sIII4s', b'glTF', 2, 28 + len(data) + len(raw), len(data), b'JSON')
            + data + struct.pack('<I4s', len(raw), b'BIN\0') + raw)


def head_views(doc, extension, mime):
    head = next(m for m in doc['materials'] if m.get('name') == 'Rocketbox_Head')
    roles = {
        'color': head['pbrMetallicRoughness']['baseColorTexture']['index'],
        'normal': head['normalTexture']['index'],
    }
    result = {}
    for role, index in roles.items():
        image = doc['images'][doc['textures'][index]['extensions'][extension]['source']]
        assert image['mimeType'] == mime
        result[role] = image['bufferView']
    assert len(set(result.values())) == 2
    return result


def view_bytes(raw, view):
    assert view['buffer'] == 0
    start = view.get('byteOffset', 0)
    return raw[start:start + view['byteLength']]


def ktx_size(data):
    assert data.startswith(MAGIC)
    return struct.unpack_from('<II', data, 20)


def filter_atlas(image, role):
    # Keep authored high spatial frequencies around the frontal face, ears
    # and iris. Softly band-limit the distant scalp and padding.
    mask = Image.new('L', image.size, 0)
    draw = ImageDraw.Draw(mask)
    draw.ellipse((465, 190, 1570, 1290), fill=255)
    draw.ellipse((420, 1725, 675, 2035), fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(radius=85))
    broad = image.resize((620, 620), Image.Resampling.LANCZOS).resize(
        image.size, Image.Resampling.LANCZOS)
    high = image.filter(ImageFilter.GaussianBlur(radius=.35 if role == 'color' else .5))
    return Image.composite(high, broad, mask)


def encode(image, role, name, temp):
    source, target = temp / (role + '.png'), temp / (role + '.ktx2')
    full_normal = role == 'normal' and name == 'marko'
    (image if full_normal else filter_atlas(image, role)).save(source)
    encoder = os.environ.get('TOKTX', 'toktx')
    color = role == 'color'
    options = ['--encode', 'etc1s', '--clevel', '2', '--qlevel', '85' if color else '115' if full_normal else '75']
    # Store all three linear normal channels, not a swizzled XY map. The
    # renderer can use the existing glTF normal shader without changes.
    subprocess.run([encoder, '--t2', '--threads', '1', '--assign_oetf',
                    'srgb' if color else 'linear', '--assign_primaries',
                    'bt709' if color else 'none', '--genmipmap', *options, target, source],
                   check=True)
    data = target.read_bytes()
    assert ktx_size(data) == (2048, 2048) and struct.unpack_from('<I', data, 40)[0] == 12
    return data


def shifted_offset(offset, length, changes, replace=False):
    for start, old_end, new in changes:
        overlaps = offset < old_end and offset + length > start
        assert not overlaps or replace and offset == start
    return offset + sum(len(new) - (end - start) for start, end, new in changes if offset >= end)


def transplant(doc, raw, replacement):
    # Both target images are ordinary views of buffer zero. Relocate later
    # ordinary and meshopt ranges, including compressed ranges in buffer zero
    # whose glTF view references the virtual meshopt fallback buffer 1.
    views = doc['bufferViews']
    refs = [(view, 'byteOffset', 'byteLength') for view in views if view['buffer'] == 0]
    for view in views:
        meshopt = view.get('extensions', {}).get('EXT_meshopt_compression')
        if meshopt and meshopt['buffer'] == 0:
            refs.append((meshopt, 'byteOffset', 'byteLength'))
    changes = []
    replaced_by_id = {}
    for index, image in replacement.items():
        view = views[index]
        assert view['buffer'] == 0 and not view.get('extensions')
        start = view.get('byteOffset', 0)
        end = start + view['byteLength']
        assert start % 4 == 0 and not any(raw[end:align(end)])
        changes.append((start, align(end), image + bytes(align(len(image)) - len(image))))
        replaced_by_id[id(view)] = image
    changes.sort()
    saved = []
    for ref, offset_key, length_key in refs:
        offset, length = ref.get(offset_key, 0), ref[length_key]
        override = replaced_by_id.get(id(ref))
        ref[offset_key] = shifted_offset(offset, length, changes, replace=override is not None)
        if override is not None:
            ref[length_key] = len(override)
        saved.append((ref, override if override is not None else raw[offset:offset + length]))
    segments, cursor = [], 0
    for start, end, new in changes:
        assert cursor <= start
        segments.extend((raw[cursor:start], new))
        cursor = end
    raw_new = b''.join((*segments, raw[cursor:]))
    for ref, expected in saved:
        assert view_bytes(raw_new, ref) == expected
    doc['buffers'][0]['byteLength'] = len(raw_new)
    return raw_new


def restore(compact, authored, output):
    output.mkdir(parents=True, exist_ok=True)
    assert output.resolve() not in {compact.resolve(), authored.resolve()}
    for name in SOURCE_SHA:
        file = name + '-rb.glb'
        before, source = (compact / file).read_bytes(), (authored / file).read_bytes()
        assert sha256(before).hexdigest() == COMPACT_SHA[name]
        assert sha256(source).hexdigest() == SOURCE_SHA[name]
        doc, raw = parse(before)
        original_doc, original_raw = parse(source)
        target_views = head_views(doc, 'KHR_texture_basisu', 'image/ktx2')
        authored_views = head_views(original_doc, 'EXT_texture_webp', 'image/webp')
        swaps, report = {}, {}
        with TemporaryDirectory() as work:
            for role, index in target_views.items():
                target = view_bytes(raw, doc['bufferViews'][index])
                original = view_bytes(original_raw, original_doc['bufferViews'][authored_views[role]])
                with Image.open(BytesIO(original)) as texture:
                    assert texture.size == (2048, 2048) and texture.mode == 'RGB'
                    swaps[index] = encode(texture, role, name, Path(work))
                assert ktx_size(target) == (1024, 1024)
                report[role] = {
                    'beforeSize': ktx_size(target), 'afterSize': ktx_size(swaps[index]),
                    'beforeBytes': len(target), 'afterBytes': len(swaps[index]),
                }
        packed = write_glb(doc, transplant(doc, raw, swaps))
        assert len(packed) <= 2_000_000, f'{file} exceeds Rocketbox budget'
        path = output / file
        path.write_bytes(packed)
        print(json.dumps({'cast': name, 'beforeBytes': len(before), 'afterBytes': len(packed),
                          'maps': report, 'sha256': sha256(packed).hexdigest()}))


if __name__ == '__main__':
    arg = ArgumentParser(description=__doc__)
    for key in ('compact', 'authored', 'output'):
        arg.add_argument(key, type=Path)
    restore(**vars(arg.parse_args()))
