"""Makes pipelines of the DXIL and shaders of the DXBC that build.mjs wrote, on WARP, Microsoft's renderer on the processor, never on the
graphics card. The root signatures and input layouts are made from the JSON maps alone, so it tests those, too.

python tools/shaders/check-d3d.py <folder> [<vertex id>+<fragment id> ...]       such as mesh.vertex_main+mesh.fragment_main
"""
import ctypes as c
import glob
import json
import os
import sys
import uuid

P, U, I, S = c.c_void_p, c.c_uint, c.c_int, c.c_size_t


def struct(called, /, **fields):
    return type(called, (c.Structure,), {'_fields_': list(fields.items())})


def guid(text):
    return (c.c_ubyte * 16)(*uuid.UUID(text).bytes_le)


def call(thing, at, *args):
    """Method `at` of a COM object; gives its HRESULT."""
    kinds = [a.__class__ if isinstance(a, c._SimpleCData) else P for a in args]
    table = c.cast(c.cast(thing, c.POINTER(P))[0], c.POINTER(P))
    return c.WINFUNCTYPE(I, P, *kinds)(table[at])(thing, *args)


Range = struct('Range', kind=I, many=U, first=U, space=U, offset=U)
Table = struct('Table', many=U, ranges=c.POINTER(Range))
Constants = struct('Constants', register=U, space=U, many=U)
Parameter = struct('Parameter', kind=I, what=type('Either', (c.Union,), {'_fields_': [('table', Table), ('constants', Constants)]}), stages=I)
Root = struct('Root', many=U, parameters=c.POINTER(Parameter), samplers=U, sampler=P, flags=U)
Bytes = struct('Bytes', at=c.c_char_p, long=S)
Element = struct('Element', name=c.c_char_p, index=U, format=I, slot=U, offset=U, step=I, rate=U)
Elements = struct('Elements', all=P, many=U)
Compute = struct('Compute', root=P, code=Bytes, node=U, cached=c.c_char_p, cached_long=S, flags=I)
Blend = struct('Blend', on=I, logic=I, a=I * 6, logic_op=I, mask=c.c_ubyte)
Raster = struct('Raster', fill=I, cull=I, ccw=I, bias=I, clamp=c.c_float, slope=c.c_float, clip=I, multi=I, lines=I, forced=U, conservative=I)
Depth = struct('Depth', on=I, write=I, compare=I, stencil=I, read_mask=c.c_ubyte, write_mask=c.c_ubyte, faces=I * 8)
Graphics = struct('Graphics', root=P, vs=Bytes, ps=Bytes, ds=Bytes, hs=Bytes, gs=Bytes, so=P * 4, coverage=I, independent=I, blend=Blend * 8, sample_mask=U, raster=Raster, depth=Depth, elements=Elements, cut=I, topology=I, targets=U, formats=I * 8, dsv=I, samples=U, quality=U, node=U, cached=c.c_char_p, cached_long=S, flags=I)

d3d11, d3d12, dxgi = c.WinDLL('d3d11'), c.WinDLL('d3d12'), c.WinDLL('dxgi')
eleven, twelve, factory, warp = P(), P(), P(), P()
if d3d11.D3D11CreateDevice(None, 5, None, 0, None, 0, 7, c.byref(eleven), None, None) < 0:  # 5: WARP
    sys.exit('no Direct3D 11 on WARP')
if dxgi.CreateDXGIFactory1(guid('1bc6ea02-ef36-464f-bf0c-21ca39e5168a'), c.byref(factory)) < 0 or call(factory, 27, guid('29038f61-3839-4626-91fd-086879011a05'), c.byref(warp)) < 0:
    sys.exit('no WARP')
if d3d12.D3D12CreateDevice(warp, 0xB000, guid('189819f1-1db6-4b57-be54-1821339b85f7'), c.byref(twelve)) < 0:
    sys.exit('no Direct3D 12 on WARP')

folder, pairs = sys.argv[1], [p.split('+') for p in sys.argv[2:]]
maps, entries, failed, many = {}, {}, 0, 0
for path in glob.glob(os.path.join(folder, '*.json')):
    m = json.load(open(path))
    maps[m['name']] = m
    entries.update({f"{m['name']}.{e['id']}": (m, e) for e in m['entries']})


def tell(what, result, more=''):
    global failed, many
    many += 1
    if result < 0:
        failed += 1
        print(f'FAIL {what}: {result & 0xffffffff:08x} {more}')


def code(entry, form):
    data = open(os.path.join(folder, entry['files'][form]), 'rb').read()
    return data, len(data)


def root(m):
    """One table for each group's views, one for its samplers, and two root constants for the first vertex and instance."""
    parameters = []
    for group in range(4):
        for samplers in (False, True):
            # Two globals can share a register, for different entry points.
            mine = {(b['d3d12']['register'], b['d3d12']['index']): b['d3d12'] for b in m['bindings'] if b['group'] == group and (b['kind'] == 'sampler') == samplers}
            ranges = [Range('tubs'.index(b['register']), 1, b['index'], b['space'], 0xFFFFFFFF) for b in mine.values()]
            if ranges:
                p = Parameter(0)
                p.what.table = Table(len(ranges), (Range * len(ranges))(*ranges))
                parameters.append(p)
    p = Parameter(1)
    p.what.constants = Constants(0, 15, 2)
    parameters.append(p)
    blob, error, made = P(), P(), P()
    d = Root(len(parameters), (Parameter * len(parameters))(*parameters), 0, None, 1)
    r = d3d12.D3D12SerializeRootSignature(c.byref(d), 1, c.byref(blob), c.byref(error))
    if r >= 0:
        table = c.cast(c.cast(blob, c.POINTER(P))[0], c.POINTER(P))
        at, long = c.WINFUNCTYPE(P, P)(table[3])(blob), c.WINFUNCTYPE(S, P)(table[4])(blob)
        r = call(twelve, 16, U(0), P(at), S(long), guid('c54a6b66-72df-4ee8-8be5-a946a1429214'), c.byref(made))
    tell(f"{m['name']} root signature", r)
    return made


def targets(entry):
    """Two sources for blending are one target."""
    return [o for o in entry['outputs'] if not o.get('blendSource')]


def layout(entry):
    formats = {'f32': 41, 'u32': 42, 'i32': 43, 'vec2<f32>': 16, 'vec3<f32>': 6, 'vec4<f32>': 2, 'vec2<u32>': 17, 'vec3<u32>': 7, 'vec4<u32>': 3, 'vec2<i32>': 18, 'vec3<i32>': 8, 'vec4<i32>': 4}
    return (Element * len(entry['inputs']))(*[Element(b'LOC', i['location'], formats[i['type']], 0, 0xFFFFFFFF, 0, 0) for i in entry['inputs']])


roots = {name: root(m) for name, m in maps.items()}
for name, (m, e) in sorted(entries.items()):
    if 'dxbc' in e['files']:
        data, long = code(e, 'dxbc')
        made = P()
        tell(f'{name} dxbc', call(eleven, {'vertex': 12, 'fragment': 15, 'compute': 18}[e['stage']], data, S(long), None, c.byref(made)))
        if e.get('inputs'):
            tell(f'{name} input layout', call(eleven, 11, layout(e), U(len(e['inputs'])), data, S(long), c.byref(made)))
    if e['stage'] == 'compute' and 'dxil' in e['files']:
        d, made = Compute(roots[m['name']], Bytes(*code(e, 'dxil'))), P()
        tell(f'{name} dxil', call(twelve, 11, c.byref(d), guid('765a30f3-f624-4c6f-a828-ace948622445'), c.byref(made)))
for one, two in pairs:
    (m, v), (_, f) = entries[one], entries[two]
    d, elements, made = Graphics(), layout(v), P()
    d.root, d.vs, d.ps, d.sample_mask, d.samples, d.topology = roots[m['name']], Bytes(*code(v, 'dxil')), Bytes(*code(f, 'dxil')), 0xFFFFFFFF, 1, 3
    d.raster = Raster(3, 1, 1, 0, 0, 0, 1, 0, 0, 0, 0)
    d.elements, d.targets = Elements(c.cast(elements, P), len(v['inputs'])), len(targets(f))
    for i, o in enumerate(targets(f)):
        d.formats[i] = 3 if 'u32' in o['type'] else 2
    for b in d.blend:
        b.a[:] = [2, 1, 1, 2, 1, 1]
        b.logic_op, b.mask = 4, 15
    tell(f'{one}+{two} dxil', call(twelve, 10, c.byref(d), guid('765a30f3-f624-4c6f-a828-ace948622445'), c.byref(made)))
print(f'{many} made on WARP, {failed} failed')
sys.exit(1 if failed else 0)
