"""Compiles and links the GLSL that build.mjs wrote, with Mesa's software driver, never on the graphics card.

python3 tools/shaders/check-gl.py <folder> [<vertex id>+<fragment id> ...]

Every file is compiled and linked by itself (a vertex shader without a fragment shader is a whole program in OpenGL). What is named as a
pair, `mesh.vertex_main+mesh.fragment_main`, is linked together, too. Runs on Linux or in WSL and needs only libEGL with Mesa.
"""
import ctypes as c
import glob
import os
import sys
import time

# Before the driver is loaded: software only, and GLSL 4.60 even where Mesa says 4.50.
os.environ.update(LIBGL_ALWAYS_SOFTWARE='1', GALLIUM_DRIVER='llvmpipe', MESA_LOADER_DRIVER_OVERRIDE='swrast', MESA_GL_VERSION_OVERRIDE='4.6', MESA_GLSL_VERSION_OVERRIDE='460', MESA_SHADER_CACHE_DISABLE='true')
egl = c.CDLL('libEGL.so.1')
egl.eglGetProcAddress.restype = c.c_void_p
egl.eglGetProcAddress.argtypes = [c.c_char_p]


def function(name, result, *args):
    at = egl.eglGetProcAddress(name.encode())
    if not at:
        sys.exit(f'{name} is missing')
    return c.CFUNCTYPE(result, *args)(at)


P, I, U = c.c_void_p, c.c_int, c.c_uint
display = function('eglGetPlatformDisplay', P, U, P, P)(0x31DD, None, None)  # EGL_PLATFORM_SURFACELESS_MESA
if not function('eglInitialize', U, P, P, P)(display, None, None):
    sys.exit('EGL does not start')
function('eglBindAPI', U, U)(0x30A2)  # EGL_OPENGL_API
wanted = (I * 7)(0x3098, 4, 0x30FB, 6, 0x30FD, 1, 0x3038)  # 4.6, core profile
context = function('eglCreateContext', P, P, P, P, P)(display, None, None, wanted)
if not context or not function('eglMakeCurrent', U, P, P, P, P)(display, None, None, context):
    sys.exit('no OpenGL 4.6 context')
driver = function('glGetString', c.c_char_p, U)(0x1F01).decode()
if 'llvmpipe' not in driver and 'softpipe' not in driver:
    sys.exit(f'this is not the software driver but {driver}')

create, source, compile_, shader_iv, shader_log = function('glCreateShader', U, U), function('glShaderSource', None, U, I, P, P), function('glCompileShader', None, U), function('glGetShaderiv', None, U, U, P), function('glGetShaderInfoLog', None, U, I, P, c.c_char_p)
program, attach, link, program_iv, program_log = function('glCreateProgram', U), function('glAttachShader', None, U, U), function('glLinkProgram', None, U), function('glGetProgramiv', None, U, U, P), function('glGetProgramInfoLog', None, U, I, P, c.c_char_p)


def said(status, log, thing, what):
    ok, text = I(0), c.create_string_buffer(1 << 16)
    status(thing, what, c.byref(ok))
    log(thing, 1 << 16, None, text)
    return ok.value, text.value.decode(errors='replace').strip()


def kind(code):
    return 0x91B9 if b'local_size_x' in code else 0x8B31 if b'gl_Position' in code else 0x8B30


folder, pairs = sys.argv[1], [p.split('+') for p in sys.argv[2:]]
shaders, failed = {}, 0
for path in sorted(glob.glob(os.path.join(folder, '*.glsl'))):
    name, begun = os.path.basename(path)[:-5], time.time()
    code = open(path, 'rb').read()
    shader = shaders[name] = create(kind(code))
    source(shader, 1, (c.c_char_p * 1)(code), None)
    compile_(shader)
    ok, text = said(shader_iv, shader_log, shader, 0x8B81)
    if ok:
        one = program()
        attach(one, shader)
        link(one)
        ok, text = said(program_iv, program_log, one, 0x8B82)
    failed += not ok
    print(f'{"ok  " if ok else "FAIL"} {name} {time.time() - begun:.1f} s' + (f'\n{text}' if not ok else ''), flush=True)
for names in pairs:
    both = program()
    for name in names:
        attach(both, shaders[name])
    link(both)
    ok, text = said(program_iv, program_log, both, 0x8B82)
    failed += not ok
    print(f'{"ok  " if ok else "FAIL"} {"+".join(names)}' + (f'\n{text}' if not ok else ''), flush=True)
print(f'{len(shaders)} files, {len(pairs)} pairs, {failed} failed, with {driver}')
sys.exit(1 if failed else 0)
