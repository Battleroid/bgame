// The calls of OpenGL 4.6 and WGL for `gl.Gl` in calls.blood: one short function for each, and no logic. The only state
// is `Table`, the pointers that the driver gave for one context. Khronos' headers aren't part of the Windows SDK, so what
// is used of them is declared here.
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

typedef uint32_t Enum;
typedef uint32_t Name;
typedef struct SyncObject *Sync;

// Found in the library itself.
#define FROM_LIBRARY(X) \
    X(HGLRC, wglCreateContext, (HDC)) \
    X(BOOL, wglDeleteContext, (HGLRC)) \
    X(BOOL, wglMakeCurrent, (HDC, HGLRC)) \
    X(HGLRC, wglGetCurrentContext, (void)) \
    X(PROC, wglGetProcAddress, (LPCSTR))

// Extensions of WGL, found with a first context.
#define FROM_FIRST_CONTEXT(X) \
    X(const char *, wglGetExtensionsStringARB, (HDC)) \
    X(HGLRC, wglCreateContextAttribsARB, (HDC, HGLRC, const int *)) \
    X(BOOL, wglSwapIntervalEXT, (int))

// OpenGL 4.6 itself, found with the context that is used from then on.
#define FROM_CONTEXT(X) \
    X(Enum, glGetError, (void)) \
    X(Enum, glGetGraphicsResetStatus, (void)) \
    X(const char *, glGetString, (Enum)) \
    X(const char *, glGetStringi, (Enum, uint32_t)) \
    X(void, glGetIntegerv, (Enum, int32_t *)) \
    X(void, glGetIntegeri_v, (Enum, uint32_t, int32_t *)) \
    X(void, glGetInteger64v, (Enum, int64_t *)) \
    X(void, glGetFloatv, (Enum, float *)) \
    X(void, glEnable, (Enum)) \
    X(void, glDisable, (Enum)) \
    X(void, glEnablei, (Enum, uint32_t)) \
    X(void, glDisablei, (Enum, uint32_t)) \
    X(void, glPixelStorei, (Enum, int32_t)) \
    X(void, glFlush, (void)) \
    X(void, glDebugMessageControl, (Enum, Enum, Enum, int32_t, const Name *, uint8_t)) \
    X(uint32_t, glGetDebugMessageLog, (uint32_t, int32_t, Enum *, Enum *, Name *, Enum *, int32_t *, char *)) \
    X(void, glClipControl, (Enum, Enum)) \
    X(void, glProvokingVertex, (Enum)) \
    X(void, glCreateBuffers, (int32_t, Name *)) \
    X(void, glDeleteBuffers, (int32_t, const Name *)) \
    X(void, glNamedBufferStorage, (Name, intptr_t, const void *, uint32_t)) \
    X(void, glNamedBufferSubData, (Name, intptr_t, intptr_t, const void *)) \
    X(void, glClearNamedBufferSubData, (Name, Enum, intptr_t, intptr_t, Enum, Enum, const void *)) \
    X(void, glCopyNamedBufferSubData, (Name, Name, intptr_t, intptr_t, intptr_t)) \
    X(void *, glMapNamedBufferRange, (Name, intptr_t, intptr_t, uint32_t)) \
    X(void, glBindBuffer, (Enum, Name)) \
    X(void, glBindBufferRange, (Enum, uint32_t, Name, intptr_t, intptr_t)) \
    X(void, glCreateTextures, (Enum, int32_t, Name *)) \
    X(void, glGenTextures, (int32_t, Name *)) \
    X(void, glDeleteTextures, (int32_t, const Name *)) \
    X(void, glTextureStorage2D, (Name, int32_t, Enum, int32_t, int32_t)) \
    X(void, glTextureStorage3D, (Name, int32_t, Enum, int32_t, int32_t, int32_t)) \
    X(void, glTextureView, (Name, Enum, Name, Enum, uint32_t, uint32_t, uint32_t, uint32_t)) \
    X(void, glTextureParameteri, (Name, Enum, int32_t)) \
    X(void, glTextureSubImage2D, (Name, int32_t, int32_t, int32_t, int32_t, int32_t, Enum, Enum, const void *)) \
    X(void, glTextureSubImage3D, (Name, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, Enum, Enum, const void *)) \
    X(void, glGetTextureSubImage, (Name, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, Enum, Enum, int32_t, void *)) \
    X(void, glClearTexImage, (Name, int32_t, Enum, Enum, const void *)) \
    X(void, glCopyImageSubData, (Name, Enum, int32_t, int32_t, int32_t, int32_t, Name, Enum, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t)) \
    X(void, glBindTextureUnit, (uint32_t, Name)) \
    X(void, glBindImageTexture, (uint32_t, Name, int32_t, uint8_t, int32_t, Enum, Enum)) \
    X(void, glCreateSamplers, (int32_t, Name *)) \
    X(void, glDeleteSamplers, (int32_t, const Name *)) \
    X(void, glSamplerParameteri, (Name, Enum, int32_t)) \
    X(void, glSamplerParameterf, (Name, Enum, float)) \
    X(void, glBindSampler, (uint32_t, Name)) \
    X(void, glCreateFramebuffers, (int32_t, Name *)) \
    X(void, glDeleteFramebuffers, (int32_t, const Name *)) \
    X(void, glNamedFramebufferTexture, (Name, Enum, Name, int32_t)) \
    X(void, glNamedFramebufferTextureLayer, (Name, Enum, Name, int32_t, int32_t)) \
    X(void, glNamedFramebufferDrawBuffers, (Name, int32_t, const Enum *)) \
    X(void, glNamedFramebufferReadBuffer, (Name, Enum)) \
    X(Enum, glCheckNamedFramebufferStatus, (Name, Enum)) \
    X(void, glBindFramebuffer, (Enum, Name)) \
    X(void, glClearNamedFramebufferfv, (Name, Enum, int32_t, const float *)) \
    X(void, glClearNamedFramebufferuiv, (Name, Enum, int32_t, const uint32_t *)) \
    X(void, glInvalidateNamedFramebufferData, (Name, int32_t, const Enum *)) \
    X(void, glBlitNamedFramebuffer, (Name, Name, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, uint32_t, Enum)) \
    X(Name, glCreateShader, (Enum)) \
    X(void, glDeleteShader, (Name)) \
    X(void, glShaderSource, (Name, int32_t, const char *const *, const int32_t *)) \
    X(void, glCompileShader, (Name)) \
    X(void, glGetShaderiv, (Name, Enum, int32_t *)) \
    X(void, glGetShaderInfoLog, (Name, int32_t, int32_t *, char *)) \
    X(Name, glCreateProgram, (void)) \
    X(void, glDeleteProgram, (Name)) \
    X(void, glAttachShader, (Name, Name)) \
    X(void, glDetachShader, (Name, Name)) \
    X(void, glLinkProgram, (Name)) \
    X(void, glGetProgramiv, (Name, Enum, int32_t *)) \
    X(void, glGetProgramInfoLog, (Name, int32_t, int32_t *, char *)) \
    X(void, glUseProgram, (Name)) \
    X(void, glCreateVertexArrays, (int32_t, Name *)) \
    X(void, glDeleteVertexArrays, (int32_t, const Name *)) \
    X(void, glBindVertexArray, (Name)) \
    X(void, glEnableVertexArrayAttrib, (Name, uint32_t)) \
    X(void, glDisableVertexArrayAttrib, (Name, uint32_t)) \
    X(void, glVertexArrayAttribFormat, (Name, uint32_t, int32_t, Enum, uint8_t, uint32_t)) \
    X(void, glVertexArrayAttribIFormat, (Name, uint32_t, int32_t, Enum, uint32_t)) \
    X(void, glVertexArrayAttribBinding, (Name, uint32_t, uint32_t)) \
    X(void, glVertexArrayBindingDivisor, (Name, uint32_t, uint32_t)) \
    X(void, glVertexArrayVertexBuffer, (Name, uint32_t, Name, intptr_t, int32_t)) \
    X(void, glVertexArrayElementBuffer, (Name, Name)) \
    X(void, glViewportIndexedf, (uint32_t, float, float, float, float)) \
    X(void, glScissor, (int32_t, int32_t, int32_t, int32_t)) \
    X(void, glCullFace, (Enum)) \
    X(void, glFrontFace, (Enum)) \
    X(void, glPolygonOffset, (float, float)) \
    X(void, glDepthFunc, (Enum)) \
    X(void, glDepthMask, (uint8_t)) \
    X(void, glColorMaski, (uint32_t, uint8_t, uint8_t, uint8_t, uint8_t)) \
    X(void, glBlendFuncSeparatei, (uint32_t, Enum, Enum, Enum, Enum)) \
    X(void, glBlendEquationSeparatei, (uint32_t, Enum, Enum)) \
    X(void, glDrawArraysInstancedBaseInstance, (Enum, int32_t, int32_t, int32_t, uint32_t)) \
    X(void, glDrawElementsInstancedBaseVertexBaseInstance, (Enum, int32_t, Enum, const void *, int32_t, int32_t, uint32_t)) \
    X(void, glDrawArraysIndirect, (Enum, const void *)) \
    X(void, glDrawElementsIndirect, (Enum, Enum, const void *)) \
    X(void, glDispatchCompute, (uint32_t, uint32_t, uint32_t)) \
    X(void, glDispatchComputeIndirect, (intptr_t)) \
    X(void, glMemoryBarrier, (uint32_t)) \
    X(void, glTextureBarrier, (void)) \
    X(void, glCreateQueries, (Enum, int32_t, Name *)) \
    X(void, glDeleteQueries, (int32_t, const Name *)) \
    X(void, glQueryCounter, (Name, Enum)) \
    X(void, glGetQueryiv, (Enum, Enum, int32_t *)) \
    X(void, glGetQueryObjectui64v, (Name, Enum, uint64_t *)) \
    X(Sync, glFenceSync, (Enum, uint32_t)) \
    X(void, glDeleteSync, (Sync)) \
    X(Enum, glClientWaitSync, (Sync, uint32_t, uint64_t))

// May be missing: GL_KHR_parallel_shader_compile.
#define FROM_EXTENSION(X) \
    X(void, glMaxShaderCompilerThreadsKHR, (uint32_t))

#define FIELD(R, N, P) R(WINAPI *N) P;
#define TEXT_OF(R, N, P) #N,
#define PLUS_ONE(R, N, P) +1
typedef struct Table { FROM_LIBRARY(FIELD) FROM_FIRST_CONTEXT(FIELD) FROM_CONTEXT(FIELD) FROM_EXTENSION(FIELD) } Table;
static const char *const names[] = { FROM_LIBRARY(TEXT_OF) FROM_FIRST_CONTEXT(TEXT_OF) FROM_CONTEXT(TEXT_OF) FROM_EXTENSION(TEXT_OF) };
static_assert(sizeof(Table) == sizeof(names), "a name for each pointer, in the same order");

// --- The library and its functions ---

uint32_t bgame_gl_count_library(void) { return 0 FROM_LIBRARY(PLUS_ONE); }
uint32_t bgame_gl_count_first(void) { return 0 FROM_FIRST_CONTEXT(PLUS_ONE); }
uint32_t bgame_gl_count_context(void) { return 0 FROM_CONTEXT(PLUS_ONE); }
uint32_t bgame_gl_count_extension(void) { return 0 FROM_EXTENSION(PLUS_ONE); }
const char *bgame_gl_function_name(uint32_t i) { return names[i]; }
Table *bgame_gl_table_new(void) { return calloc(1, sizeof(Table)); }
void bgame_gl_table_free(Table *t) { free(t); }
HMODULE bgame_gl_library_open(const uint16_t *path, uint32_t flags) { return LoadLibraryExW((LPCWSTR)path, NULL, flags); }
void bgame_gl_library_close(HMODULE library) { FreeLibrary(library); }
uint64_t bgame_gl_ask_library(HMODULE library, uint32_t i) { return (uint64_t)GetProcAddress(library, names[i]); }
uint64_t bgame_gl_ask_driver(const Table *t, uint32_t i) { return (uint64_t)t->wglGetProcAddress(names[i]); }
void bgame_gl_keep(Table *t, uint32_t i, uint64_t pointer) { ((uint64_t *)t)[i] = pointer; }
uint32_t bgame_gl_last_error(void) { return GetLastError(); }

// --- Windows and contexts ---

// "STATIC" is a class that every process has. A window for messages alone gets no broadcasts, so nobody has to answer them.
HWND bgame_gl_message_window(void) { return CreateWindowExW(0, L"STATIC", L"", 0, 0, 0, 16, 16, HWND_MESSAGE, NULL, NULL, NULL); }
// For the tests: one with a frame and a picture, shown or not.
HWND bgame_gl_test_window(int32_t w, int32_t h, bool shown) { return CreateWindowExW(WS_EX_NOACTIVATE, L"STATIC", L"bgame gl", WS_POPUP | (shown ? WS_VISIBLE : 0), 32, 32, w, h, NULL, NULL, NULL, NULL); }
bool bgame_gl_test_resize(HWND w, int32_t width, int32_t height) { return SetWindowPos(w, NULL, 0, 0, width, height, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE); }
void bgame_gl_destroy_window(HWND w) { DestroyWindow(w); }
HDC bgame_gl_get_dc(HWND w) { return GetDC(w); }
void bgame_gl_release_dc(HWND w, HDC dc) { ReleaseDC(w, dc); }
bool bgame_gl_client_size(HWND w, int32_t *width, int32_t *height) { RECT r = {0}; bool ok = GetClientRect(w, &r); *width = r.right; *height = r.bottom; return ok; }
// These five are Windows' own and pass the call on to the `opengl32.dll` that is loaded. That library has functions like
// them, but a context made after its `wglSetPixelFormat` is refused.
static const PIXELFORMATDESCRIPTOR wanted = { .nSize = sizeof(PIXELFORMATDESCRIPTOR), .nVersion = 1, .dwFlags = PFD_DRAW_TO_WINDOW | PFD_SUPPORT_OPENGL | PFD_DOUBLEBUFFER, .iPixelType = PFD_TYPE_RGBA, .cColorBits = 24, .cAlphaBits = 8 };
int32_t bgame_gl_choose_format(HDC dc) { return ChoosePixelFormat(dc, &wanted); }
int32_t bgame_gl_current_format(HDC dc) { return GetPixelFormat(dc); }
bool bgame_gl_set_format(HDC dc, int32_t format) { return SetPixelFormat(dc, format, &wanted); }
uint32_t bgame_gl_format_flags(HDC dc, int32_t format) { PIXELFORMATDESCRIPTOR d = {0}; DescribePixelFormat(dc, format, sizeof d, &d); return d.dwFlags; }
HGLRC bgame_gl_first_context(const Table *t, HDC dc) { return t->wglCreateContext(dc); }
HGLRC bgame_gl_create_context(const Table *t, HDC dc, const int32_t *attributes) { return t->wglCreateContextAttribsARB(dc, NULL, attributes); }
bool bgame_gl_delete_context(const Table *t, HGLRC c) { return t->wglDeleteContext(c); }
bool bgame_gl_make_current(const Table *t, HDC dc, HGLRC c) { return t->wglMakeCurrent(dc, c); }
bool bgame_gl_make_none_current(const Table *t) { return t->wglMakeCurrent(NULL, NULL); }
bool bgame_gl_is_current(const Table *t, HGLRC c) { return t->wglGetCurrentContext() == c; }
const char *bgame_gl_window_extensions(const Table *t, HDC dc) { return t->wglGetExtensionsStringARB(dc); }
bool bgame_gl_swap_interval(const Table *t, int32_t pictures) { return t->wglSwapIntervalEXT(pictures); }
bool bgame_gl_swap_buffers(HDC dc) { return SwapBuffers(dc); }

// --- What the context is, and what it says ---

uint32_t bgame_gl_get_error(const Table *t) { return t->glGetError(); }
uint32_t bgame_gl_reset_status(const Table *t) { return t->glGetGraphicsResetStatus(); }
const char *bgame_gl_get_string(const Table *t, Enum what) { return t->glGetString(what); }
const char *bgame_gl_get_extension(const Table *t, uint32_t i) { return t->glGetStringi(0x1F03, i); }
// Some of them are up to four numbers.
int32_t bgame_gl_get_i32(const Table *t, Enum what, uint32_t which) { int32_t v[4] = {0}; t->glGetIntegerv(what, v); return v[which & 3]; }
int32_t bgame_gl_get_i32_at(const Table *t, Enum what, uint32_t i) { int32_t v = 0; t->glGetIntegeri_v(what, i, &v); return v; }
int64_t bgame_gl_get_i64(const Table *t, Enum what) { int64_t v = 0; t->glGetInteger64v(what, &v); return v; }
float bgame_gl_get_f32(const Table *t, Enum what) { float v = 0; t->glGetFloatv(what, &v); return v; }
void bgame_gl_enable(const Table *t, Enum what) { t->glEnable(what); }
void bgame_gl_disable(const Table *t, Enum what) { t->glDisable(what); }
void bgame_gl_enable_at(const Table *t, Enum what, uint32_t i) { t->glEnablei(what, i); }
void bgame_gl_disable_at(const Table *t, Enum what, uint32_t i) { t->glDisablei(what, i); }
void bgame_gl_pixel_store(const Table *t, Enum what, int32_t v) { t->glPixelStorei(what, v); }
void bgame_gl_flush(const Table *t) { t->glFlush(); }
void bgame_gl_debug_control(const Table *t, Enum severity, bool on) { t->glDebugMessageControl(0x1100, 0x1100, severity, 0, NULL, on); }
bool bgame_gl_debug_next(const Table *t, Enum *source, Enum *kind, Name *id, Enum *severity, int32_t *length, char *text, size_t room) { return t->glGetDebugMessageLog(1, (int32_t)room, source, kind, id, severity, length, text) != 0; }
void bgame_gl_clip_control(const Table *t, Enum origin, Enum depth) { t->glClipControl(origin, depth); }
void bgame_gl_provoking_vertex(const Table *t, Enum which) { t->glProvokingVertex(which); }

// --- Buffers ---

Name bgame_gl_create_buffer(const Table *t) { Name n = 0; t->glCreateBuffers(1, &n); return n; }
void bgame_gl_delete_buffer(const Table *t, Name b) { t->glDeleteBuffers(1, &b); }
void bgame_gl_buffer_storage(const Table *t, Name b, uint64_t size, const uint8_t *bytes, uint32_t flags) { t->glNamedBufferStorage(b, (intptr_t)size, bytes, flags); }
void bgame_gl_buffer_write(const Table *t, Name b, uint64_t offset, const uint8_t *bytes, size_t size) { t->glNamedBufferSubData(b, (intptr_t)offset, (intptr_t)size, bytes); }
void bgame_gl_buffer_zero(const Table *t, Name b, uint64_t offset, uint64_t size) { t->glClearNamedBufferSubData(b, 0x8236, (intptr_t)offset, (intptr_t)size, 0x8D94, 0x1405, NULL); }
void bgame_gl_buffer_copy(const Table *t, Name from, uint64_t from_at, Name to, uint64_t to_at, uint64_t size) { t->glCopyNamedBufferSubData(from, to, (intptr_t)from_at, (intptr_t)to_at, (intptr_t)size); }
const uint8_t *bgame_gl_buffer_map(const Table *t, Name b, uint64_t size, uint32_t access) { return t->glMapNamedBufferRange(b, 0, (intptr_t)size, access); }
void bgame_gl_mapped_read(const uint8_t *from, uint64_t offset, uint8_t *out, size_t size) { memcpy(out, from + offset, size); }
void bgame_gl_bind_buffer(const Table *t, Enum target, Name b) { t->glBindBuffer(target, b); }
void bgame_gl_bind_range(const Table *t, Enum target, uint32_t at, Name b, uint64_t offset, uint64_t size) { t->glBindBufferRange(target, at, b, (intptr_t)offset, (intptr_t)size); }

// --- Textures and samplers ---

Name bgame_gl_create_texture(const Table *t, Enum target) { Name n = 0; t->glCreateTextures(target, 1, &n); return n; }
Name bgame_gl_reserve_texture(const Table *t) { Name n = 0; t->glGenTextures(1, &n); return n; }
void bgame_gl_delete_texture(const Table *t, Name x) { t->glDeleteTextures(1, &x); }
void bgame_gl_texture_storage(const Table *t, Name x, uint32_t mips, Enum format, uint32_t w, uint32_t h) { t->glTextureStorage2D(x, (int32_t)mips, format, (int32_t)w, (int32_t)h); }
void bgame_gl_texture_storage_layers(const Table *t, Name x, uint32_t mips, Enum format, uint32_t w, uint32_t h, uint32_t layers) { t->glTextureStorage3D(x, (int32_t)mips, format, (int32_t)w, (int32_t)h, (int32_t)layers); }
void bgame_gl_texture_view(const Table *t, Name x, Enum target, Name of, Enum format, uint32_t mip, uint32_t mips, uint32_t layer, uint32_t layers) { t->glTextureView(x, target, of, format, mip, mips, layer, layers); }
void bgame_gl_texture_parameter(const Table *t, Name x, Enum what, Enum v) { t->glTextureParameteri(x, what, (int32_t)v); }
void bgame_gl_texture_write(const Table *t, Name to, uint32_t mip, uint32_t x, uint32_t y, uint32_t w, uint32_t h, Enum format, Enum type, const uint8_t *bytes) { t->glTextureSubImage2D(to, (int32_t)mip, (int32_t)x, (int32_t)y, (int32_t)w, (int32_t)h, format, type, bytes); }
void bgame_gl_texture_write_layer(const Table *t, Name to, uint32_t mip, uint32_t x, uint32_t y, uint32_t layer, uint32_t w, uint32_t h, Enum format, Enum type, const uint8_t *bytes) { t->glTextureSubImage3D(to, (int32_t)mip, (int32_t)x, (int32_t)y, (int32_t)layer, (int32_t)w, (int32_t)h, 1, format, type, bytes); }
// Into the buffer at GL_PIXEL_PACK_BUFFER.
void bgame_gl_texture_read(const Table *t, Name from, uint32_t mip, uint32_t x, uint32_t y, uint32_t layer, uint32_t w, uint32_t h, Enum format, Enum type, uint32_t room, uint64_t offset) { t->glGetTextureSubImage(from, (int32_t)mip, (int32_t)x, (int32_t)y, (int32_t)layer, (int32_t)w, (int32_t)h, 1, format, type, (int32_t)room, (void *)(uintptr_t)offset); }
// The one pixel of a depth texture. It waits for the card.
float bgame_gl_read_depth(const Table *t, Name x) { float v = 0; t->glGetTextureSubImage(x, 0, 0, 0, 0, 1, 1, 1, 0x1902, 0x1406, sizeof v, &v); return v; }
void bgame_gl_texture_zero(const Table *t, Name x, uint32_t mip, Enum format, Enum type) { t->glClearTexImage(x, (int32_t)mip, format, type, NULL); }
void bgame_gl_texture_copy(const Table *t, Name from, Enum from_target, const uint32_t from_at[4], Name to, Enum to_target, const uint32_t to_at[4], uint32_t w, uint32_t h) {
    t->glCopyImageSubData(from, from_target, (int32_t)from_at[0], (int32_t)from_at[1], (int32_t)from_at[2], (int32_t)from_at[3], to, to_target, (int32_t)to_at[0], (int32_t)to_at[1], (int32_t)to_at[2], (int32_t)to_at[3], (int32_t)w, (int32_t)h, 1);
}
void bgame_gl_bind_texture(const Table *t, uint32_t unit, Name x) { t->glBindTextureUnit(unit, x); }
void bgame_gl_bind_image(const Table *t, uint32_t unit, Name x, Enum format) { t->glBindImageTexture(unit, x, 0, 1, 0, 0x88B9, format); }
Name bgame_gl_create_sampler(const Table *t) { Name n = 0; t->glCreateSamplers(1, &n); return n; }
void bgame_gl_delete_sampler(const Table *t, Name s) { t->glDeleteSamplers(1, &s); }
void bgame_gl_sampler_enum(const Table *t, Name s, Enum what, Enum v) { t->glSamplerParameteri(s, what, (int32_t)v); }
void bgame_gl_sampler_f32(const Table *t, Name s, Enum what, float v) { t->glSamplerParameterf(s, what, v); }
void bgame_gl_bind_sampler(const Table *t, uint32_t unit, Name s) { t->glBindSampler(unit, s); }

// --- Framebuffers ---

Name bgame_gl_create_framebuffer(const Table *t) { Name n = 0; t->glCreateFramebuffers(1, &n); return n; }
void bgame_gl_delete_framebuffer(const Table *t, Name f) { t->glDeleteFramebuffers(1, &f); }
void bgame_gl_attach(const Table *t, Name f, Enum where, Name x, uint32_t mip) { t->glNamedFramebufferTexture(f, where, x, (int32_t)mip); }
void bgame_gl_attach_layer(const Table *t, Name f, Enum where, Name x, uint32_t mip, uint32_t layer) { t->glNamedFramebufferTextureLayer(f, where, x, (int32_t)mip, (int32_t)layer); }
void bgame_gl_draw_buffers(const Table *t, Name f, const Enum *which, size_t count) { t->glNamedFramebufferDrawBuffers(f, (int32_t)count, which); }
void bgame_gl_read_buffer(const Table *t, Name f, Enum which) { t->glNamedFramebufferReadBuffer(f, which); }
uint32_t bgame_gl_framebuffer_status(const Table *t, Name f) { return t->glCheckNamedFramebufferStatus(f, 0x8D40); }
void bgame_gl_bind_framebuffer(const Table *t, Name f) { t->glBindFramebuffer(0x8D40, f); }
void bgame_gl_clear_f32(const Table *t, Name f, Enum what, uint32_t i, const float v[4]) { t->glClearNamedFramebufferfv(f, what, (int32_t)i, v); }
void bgame_gl_clear_u32(const Table *t, Name f, uint32_t i, const uint32_t v[4]) { t->glClearNamedFramebufferuiv(f, 0x1800, (int32_t)i, v); }
void bgame_gl_invalidate(const Table *t, Name f, const Enum *which, size_t count) { t->glInvalidateNamedFramebufferData(f, (int32_t)count, which); }
// 0 is the window's. Both rectangles are left, one side, right, the other side: a pair the other way around turns it over.
void bgame_gl_blit(const Table *t, Name from, Name to, const int32_t a[4], const int32_t b[4]) { t->glBlitNamedFramebuffer(from, to, a[0], a[1], a[2], a[3], b[0], b[1], b[2], b[3], 0x4000, 0x2600); }

// --- Shaders and programs ---

Name bgame_gl_create_shader(const Table *t, Enum stage) { return t->glCreateShader(stage); }
void bgame_gl_delete_shader(const Table *t, Name s) { t->glDeleteShader(s); }
void bgame_gl_shader_source(const Table *t, Name s, const uint8_t *text, size_t size) { const char *p = (const char *)text; int32_t n = (int32_t)size; t->glShaderSource(s, 1, &p, &n); }
void bgame_gl_compile(const Table *t, Name s) { t->glCompileShader(s); }
int32_t bgame_gl_shader_i32(const Table *t, Name s, Enum what) { int32_t v = 0; t->glGetShaderiv(s, what, &v); return v; }
int32_t bgame_gl_shader_log(const Table *t, Name s, uint8_t *text, size_t room) { int32_t n = 0; t->glGetShaderInfoLog(s, (int32_t)room, &n, (char *)text); return n; }
Name bgame_gl_create_program(const Table *t) { return t->glCreateProgram(); }
void bgame_gl_delete_program(const Table *t, Name p) { t->glDeleteProgram(p); }
void bgame_gl_attach_shader(const Table *t, Name p, Name s) { t->glAttachShader(p, s); }
void bgame_gl_detach_shader(const Table *t, Name p, Name s) { t->glDetachShader(p, s); }
void bgame_gl_link(const Table *t, Name p) { t->glLinkProgram(p); }
int32_t bgame_gl_program_i32(const Table *t, Name p, Enum what) { int32_t v = 0; t->glGetProgramiv(p, what, &v); return v; }
int32_t bgame_gl_program_log(const Table *t, Name p, uint8_t *text, size_t room) { int32_t n = 0; t->glGetProgramInfoLog(p, (int32_t)room, &n, (char *)text); return n; }
void bgame_gl_use_program(const Table *t, Name p) { t->glUseProgram(p); }
void bgame_gl_compiler_threads(const Table *t, uint32_t most) { t->glMaxShaderCompilerThreadsKHR(most); }

// --- Vertices ---

Name bgame_gl_create_vertex_array(const Table *t) { Name n = 0; t->glCreateVertexArrays(1, &n); return n; }
void bgame_gl_delete_vertex_array(const Table *t, Name v) { t->glDeleteVertexArrays(1, &v); }
void bgame_gl_bind_vertex_array(const Table *t, Name v) { t->glBindVertexArray(v); }
void bgame_gl_attribute_on(const Table *t, Name v, uint32_t at) { t->glEnableVertexArrayAttrib(v, at); }
void bgame_gl_attribute_off(const Table *t, Name v, uint32_t at) { t->glDisableVertexArrayAttrib(v, at); }
void bgame_gl_attribute_f32(const Table *t, Name v, uint32_t at, uint32_t count, Enum type, bool normalized, uint32_t offset) { t->glVertexArrayAttribFormat(v, at, (int32_t)count, type, normalized, offset); }
void bgame_gl_attribute_u32(const Table *t, Name v, uint32_t at, uint32_t count, Enum type, uint32_t offset) { t->glVertexArrayAttribIFormat(v, at, (int32_t)count, type, offset); }
void bgame_gl_attribute_slot(const Table *t, Name v, uint32_t at, uint32_t slot) { t->glVertexArrayAttribBinding(v, at, slot); }
void bgame_gl_slot_divisor(const Table *t, Name v, uint32_t slot, uint32_t instances) { t->glVertexArrayBindingDivisor(v, slot, instances); }
void bgame_gl_slot_buffer(const Table *t, Name v, uint32_t slot, Name b, uint64_t offset, uint32_t stride) { t->glVertexArrayVertexBuffer(v, slot, b, (intptr_t)offset, (int32_t)stride); }
void bgame_gl_index_buffer(const Table *t, Name v, Name b) { t->glVertexArrayElementBuffer(v, b); }

// --- Drawing ---

void bgame_gl_viewport(const Table *t, float x, float y, float w, float h) { t->glViewportIndexedf(0, x, y, w, h); }
void bgame_gl_scissor(const Table *t, uint32_t x, uint32_t y, uint32_t w, uint32_t h) { t->glScissor((int32_t)x, (int32_t)y, (int32_t)w, (int32_t)h); }
void bgame_gl_cull_face(const Table *t, Enum which) { t->glCullFace(which); }
void bgame_gl_front_face(const Table *t, Enum which) { t->glFrontFace(which); }
void bgame_gl_polygon_offset(const Table *t, float slope, float steps) { t->glPolygonOffset(slope, steps); }
void bgame_gl_depth_func(const Table *t, Enum compare) { t->glDepthFunc(compare); }
void bgame_gl_depth_mask(const Table *t, bool write) { t->glDepthMask(write); }
void bgame_gl_color_mask(const Table *t, uint32_t i, bool r, bool g, bool b, bool a) { t->glColorMaski(i, r, g, b, a); }
void bgame_gl_blend_factors(const Table *t, uint32_t i, Enum src, Enum dst, Enum src_alpha, Enum dst_alpha) { t->glBlendFuncSeparatei(i, src, dst, src_alpha, dst_alpha); }
void bgame_gl_blend_op(const Table *t, uint32_t i, Enum color, Enum alpha) { t->glBlendEquationSeparatei(i, color, alpha); }
void bgame_gl_draw(const Table *t, Enum mode, uint32_t first, uint32_t count, uint32_t instances, uint32_t first_instance) { t->glDrawArraysInstancedBaseInstance(mode, (int32_t)first, (int32_t)count, (int32_t)instances, first_instance); }
void bgame_gl_draw_indexed(const Table *t, Enum mode, uint32_t count, Enum type, uint64_t offset, uint32_t instances, int32_t base_vertex, uint32_t first_instance) { t->glDrawElementsInstancedBaseVertexBaseInstance(mode, (int32_t)count, type, (const void *)(uintptr_t)offset, (int32_t)instances, base_vertex, first_instance); }
void bgame_gl_draw_indirect(const Table *t, Enum mode, uint64_t offset) { t->glDrawArraysIndirect(mode, (const void *)(uintptr_t)offset); }
void bgame_gl_draw_indexed_indirect(const Table *t, Enum mode, Enum type, uint64_t offset) { t->glDrawElementsIndirect(mode, type, (const void *)(uintptr_t)offset); }
void bgame_gl_dispatch(const Table *t, uint32_t x, uint32_t y, uint32_t z) { t->glDispatchCompute(x, y, z); }
void bgame_gl_dispatch_indirect(const Table *t, uint64_t offset) { t->glDispatchComputeIndirect((intptr_t)offset); }
void bgame_gl_memory_barrier(const Table *t, uint32_t bits) { t->glMemoryBarrier(bits); }
void bgame_gl_texture_barrier(const Table *t) { t->glTextureBarrier(); }

// --- Time and fences ---

Name bgame_gl_create_time_query(const Table *t) { Name n = 0; t->glCreateQueries(0x8E28, 1, &n); return n; }
void bgame_gl_delete_query(const Table *t, Name q) { t->glDeleteQueries(1, &q); }
void bgame_gl_note_time(const Table *t, Name q) { t->glQueryCounter(q, 0x8E28); }
int32_t bgame_gl_time_bits(const Table *t) { int32_t v = 0; t->glGetQueryiv(0x8E28, 0x8864, &v); return v; }
uint64_t bgame_gl_read_time(const Table *t, Name q) { uint64_t v = 0; t->glGetQueryObjectui64v(q, 0x8866, &v); return v; }
Sync bgame_gl_fence(const Table *t) { return t->glFenceSync(0x9117, 0); }
void bgame_gl_delete_fence(const Table *t, Sync s) { t->glDeleteSync(s); }
uint32_t bgame_gl_wait_fence(const Table *t, Sync s, uint32_t flags, uint64_t nanoseconds) { return t->glClientWaitSync(s, flags, nanoseconds); }
#endif
