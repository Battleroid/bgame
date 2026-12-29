"""Makes pipelines of the SPIR-V that build.mjs wrote, on SwiftShader, the Vulkan driver on the processor that Chrome and Edge bring along,
never on the graphics card. The layouts are made from the JSON maps alone, so it tests those, too. It is no validator: that is spirv-val.

python tools/shaders/check-vk.py <folder> <vk_swiftshader.dll> [<vertex id>+<fragment id> ...]
"""
import ctypes as c
import glob
import json
import os
import sys

P, U, I, L = c.c_void_p, c.c_uint32, c.c_int32, c.c_uint64


def struct(called, /, **fields):
    return type(called, (c.Structure,), {'_fields_': list(fields.items())})


def chain(kind, **fields):
    """A struct that begins as all of Vulkan's do."""
    made = struct('Vk', kind=U, next=P, **fields)
    return lambda *args: made(kind, None, *args)


kept = []


def pointer(thing):
    kept.append(thing)  # a struct's member doesn't hold on to what it points to
    return c.cast(c.pointer(thing), P)


driver = c.WinDLL(os.path.abspath(sys.argv[2]))
driver.vk_icdGetInstanceProcAddr.restype, driver.vk_icdGetInstanceProcAddr.argtypes = P, [P, c.c_char_p]
driver.vk_icdNegotiateLoaderICDInterfaceVersion(c.byref(U(5)))  # what a loader says first
instance, device = P(), P()


def vk(name, *args, result=I):
    at = driver.vk_icdGetInstanceProcAddr(instance, name.encode())
    if not at:
        sys.exit(f'{name} is missing')
    return c.WINFUNCTYPE(result, *[a.__class__ if isinstance(a, c._SimpleCData) else P for a in args])(at)(*args)


app = chain(0, name=c.c_char_p, version=U, engine=c.c_char_p, engine_version=U, api=U)(b'check', 0, b'', 0, 1 << 22 | 1 << 12)
result = vk('vkCreateInstance', pointer(chain(1, flags=U, app=P, layers=U, layer_names=P, extensions=U, extension_names=P)(0, pointer(app), 0, None, 0, None)), None, c.byref(instance))
if result:
    sys.exit(f'no Vulkan: {result}')
one, card = U(1), P()
vk('vkEnumeratePhysicalDevices', instance, c.byref(one), c.byref(card))
about = c.create_string_buffer(4096)
vk('vkGetPhysicalDeviceProperties', card, about, result=None)
name = about.raw[20:276].split(b'\0')[0].decode()
if 'SwiftShader' not in name:
    sys.exit(f'this is not SwiftShader but {name}')
high = (c.c_float * 1)(1.0)
queue = chain(2, flags=U, family=U, many=U, high=P)(0, 0, 1, pointer(high))
if vk('vkCreateDevice', card, pointer(chain(3, flags=U, queues=U, queue=P, layers=U, layer_names=P, extensions=U, extension_names=P, features=P)(0, 1, pointer(queue), 0, None, 0, None, None)), None, c.byref(device)):
    sys.exit('no device')

folder, pairs = sys.argv[1], [p.split('+') for p in sys.argv[3:]]
STAGES = {'vertex': 1, 'fragment': 16, 'compute': 32}
KINDS = {'sampler': 0, 'texture': 2, 'storageTexture': 3, 'uniform': 6, 'storage': 7}
Binding = struct('Binding', binding=U, kind=I, many=U, stages=U, samplers=P)
StageOf = struct('StageOf', type=U, next=P, flags=U, stage=U, module=L, name=c.c_char_p, special=P)
entries, layouts, failed, many = {}, {}, 0, 0


def tell(what, result):
    global failed, many
    many += 1
    if result:
        failed += 1
        print(f'FAIL {what}: {result}')


def create(call, what, info):
    made = L()
    tell(what, vk(call, device, pointer(info), None, c.byref(made)))
    return made.value


for path in sorted(glob.glob(os.path.join(folder, '*.json'))):
    m = json.load(open(path))
    if any(b['kind'] == 'rayScene' for b in m['bindings']):
        print(f"skip {m['name']}: SwiftShader has no ray queries")
        continue
    sets = []
    for group in range(1 + max([b['group'] for b in m['bindings']], default=-1)):
        # Two entry points may use one binding for different things. Then each would need a layout of its own.
        mine = {b['vulkan']['binding']: Binding(b['vulkan']['binding'], KINDS[b['kind']], 1, sum(STAGES[s] for s in b['stages']), None) for b in m['bindings'] if b['vulkan']['set'] == group}
        sets.append(create('vkCreateDescriptorSetLayout', f"{m['name']} set {group}", chain(32, flags=U, many=U, all=P)(0, len(mine), pointer((Binding * max(1, len(mine)))(*mine.values())))))
    layouts[m['name']] = create('vkCreatePipelineLayout', f"{m['name']} layout", chain(30, flags=U, many=U, sets=P, pushes=U, push=P)(0, len(sets), pointer((L * max(1, len(sets)))(*sets)), 0, None))
    entries.update({f"{m['name']}.{e['id']}": (m['name'], e) for e in m['entries']})


def stage(entry):
    data = open(os.path.join(folder, entry['files']['spv']), 'rb').read()
    words = c.create_string_buffer(data, len(data))
    return StageOf(18, None, 0, STAGES[entry['stage']], create('vkCreateShaderModule', entry['files']['spv'], chain(16, flags=U, size=c.c_size_t, code=P)(0, len(data), pointer(words))), entry['name'].encode(), None)


for name, (shader, e) in sorted(entries.items()):
    if e.get('capabilities'):
        print(f"skip {name}: SwiftShader may not have {', '.join(e['capabilities'])}")
    elif e['stage'] == 'compute':
        info, made = struct('Compute', type=U, next=P, flags=U, stage=StageOf, layout=L, base=L, index=I)(29, None, 0, stage(e), layouts[shader], 0, -1), L()
        tell(name, vk('vkCreateComputePipelines', device, L(0), U(1), pointer(info), None, c.byref(made)))
FORMATS = {'f32': 100, 'u32': 98, 'i32': 99, 'vec2<f32>': 103, 'vec3<f32>': 106, 'vec4<f32>': 109, 'vec2<u32>': 101, 'vec3<u32>': 104, 'vec4<u32>': 107}
for a, b in pairs:
    (shader, v), (_, f) = entries[a], entries[b]
    outputs = [o for o in f['outputs'] if not o.get('blendSource')]  # two sources for blending are one target
    Seen, Ref = struct('Seen', flags=U, format=I, samples=U, load=I, store=I, sload=I, sstore=I, first=I, last=I), struct('Ref', at=U, layout=I)
    n = max(1, len(outputs))
    seen, refs = (Seen * n)(*[Seen(0, FORMATS[o['type']], 1, 2, 1, 2, 1, 0, 2) for o in outputs]), (Ref * n)(*[Ref(i, 2) for i in range(n)])
    sub = struct('Sub', flags=U, point=I, inputs=U, input=P, colors=U, color=P, resolve=P, depth=P, keeps=U, keep=P)(0, 0, 0, None, len(outputs), pointer(refs), None, None, 0, None)
    into = create('vkCreateRenderPass', f'{a}+{b} pass', chain(38, flags=U, many=U, all=P, subs=U, sub=P, waits=U, wait=P)(0, len(outputs), pointer(seen), 1, pointer(sub), 0, None))
    At, Buffer = struct('At', location=U, binding=U, format=I, offset=U), struct('Buffer', binding=U, stride=U, rate=I)
    at, buffers = (At * max(1, len(v['inputs'])))(*[At(i['location'], 0, FORMATS[i['type']], 16 * k) for k, i in enumerate(v['inputs'])]), (Buffer * 1)(Buffer(0, 16 * max(1, len(v['inputs'])), 0))
    has = len(v['inputs']) > 0
    Blend = struct('Blend', on=U, a=I * 6, mask=U)
    blends = (Blend * n)(*[Blend(0, (I * 6)(1, 0, 0, 1, 0, 0), 15) for _ in range(n)])
    View, Cut = c.c_float * 6, I * 4
    parts = [chain(19, flags=U, buffers=U, buffer=P, many=U, at=P)(0, int(has), pointer(buffers), len(v['inputs']), pointer(at)), chain(20, flags=U, topology=I, restart=U)(0, 3, 0), chain(22, flags=U, views=U, view=P, cuts=U, cut=P)(0, 1, pointer(View(0, 64, 64, -64, 0, 1)), 1, pointer(Cut(0, 0, 64, 64))),
             chain(23, flags=U, clamp=U, off=U, fill=I, cull=U, front=I, bias=U, constant=c.c_float, most=c.c_float, slope=c.c_float, line=c.c_float)(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1), chain(24, flags=U, samples=U, shade=U, least=c.c_float, mask=P, alpha=U, one=U)(0, 1, 0, 0, None, 0, 0), chain(26, flags=U, logic=U, op=I, many=U, all=P, constants=c.c_float * 4)(0, 0, 0, len(outputs), pointer(blends), (c.c_float * 4)())]
    stages = (StageOf * 2)(stage(v), stage(f))
    info, made = chain(28, flags=U, stages=U, stage=P, vertex=P, assembly=P, tess=P, view=P, raster=P, multi=P, depth=P, blend=P, dynamic=P, layout=L, into=L, sub=U, base=L, index=I)(0, 2, pointer(stages), pointer(parts[0]), pointer(parts[1]), None, pointer(parts[2]), pointer(parts[3]), pointer(parts[4]), None, pointer(parts[5]), None, layouts[shader], into, 0, 0, -1), L()
    tell(f'{a}+{b}', vk('vkCreateGraphicsPipelines', device, L(0), U(1), pointer(info), None, c.byref(made)))
print(f'{many} made on SwiftShader, {failed} failed')
sys.exit(1 if failed else 0)
