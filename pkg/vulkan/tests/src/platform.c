// The least of a system that a test needs: Vulkan's loader, and a window or a surface without one.
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

typedef void (*Any)(void);
#if defined(_WIN32)
  #define CALL __stdcall
#else
  #define CALL
#endif
typedef Any(CALL* Loader)(void* instance, const char* name);

// `BGAME_VULKAN_LOADER` names a driver to load past the system's loader, such as SwiftShader's library.
#if defined(_WIN32)
  #define WIN32_LEAN_AND_MEAN
  #include <windows.h>
Loader bgame_vkt_loader(void) {
    const char* path = getenv("BGAME_VULKAN_LOADER");
    HMODULE lib = LoadLibraryA(path ? path : "vulkan-1.dll");
    if (!lib) return NULL;
    Loader l = (Loader)(void*)GetProcAddress(lib, "vkGetInstanceProcAddr");
    return l ? l : (Loader)(void*)GetProcAddress(lib, "vk_icdGetInstanceProcAddr");
}
#else
  #include <dlfcn.h>
Loader bgame_vkt_loader(void) {
    const char* path = getenv("BGAME_VULKAN_LOADER");
    void* lib = dlopen(path ? path : "libvulkan.so.1", RTLD_NOW);
    if (!lib) return NULL;
    Loader l = (Loader)dlsym(lib, "vkGetInstanceProcAddr");
    return l ? l : (Loader)dlsym(lib, "vk_icdGetInstanceProcAddr");
}
#endif

uint32_t bgame_vkt_has(const char* name) { return getenv(name) != NULL; }

typedef struct { uint32_t type; const void* next; uint32_t flags; } Headless;
typedef int32_t(CALL* CreateHeadless)(void*, const Headless*, const void*, void**);
void* bgame_vkt_headless(void* instance) {
    CreateHeadless make = (CreateHeadless)bgame_vkt_loader()(instance, "vkCreateHeadlessSurfaceEXT");
    Headless info = { 1000256000, NULL, 0 };
    void* made = NULL;
    return make && make(instance, &info, NULL, &made) == 0 ? made : NULL;
}

#if defined(_WIN32)
static LRESULT CALLBACK seen(HWND w, UINT m, WPARAM a, LPARAM b) { return DefWindowProcA(w, m, a, b); }
void* bgame_vkt_open(int32_t width, int32_t height) {
    SetProcessDPIAware();
    WNDCLASSA c = { .lpfnWndProc = seen, .hInstance = GetModuleHandleA(NULL), .lpszClassName = "bgame_vulkan_tests" };
    RegisterClassA(&c);
    RECT r = { 0, 0, width, height };
    AdjustWindowRect(&r, WS_OVERLAPPEDWINDOW, FALSE);
    HWND w = CreateWindowExA(WS_EX_NOACTIVATE | WS_EX_TOPMOST, "bgame_vulkan_tests", "bgame_vulkan", WS_OVERLAPPEDWINDOW, 80, 80, r.right - r.left, r.bottom - r.top, NULL, NULL, c.hInstance, NULL);
    if (w) ShowWindow(w, SW_SHOWNOACTIVATE);
    return w;
}
void bgame_vkt_close(void* w) { DestroyWindow(w); }
void bgame_vkt_pump(void* w) { MSG m; while (PeekMessageA(&m, w, 0, 0, PM_REMOVE)) { TranslateMessage(&m); DispatchMessageA(&m); } }
void bgame_vkt_resize(void* w, int32_t width, int32_t height) {
    RECT r = { 0, 0, width, height };
    AdjustWindowRect(&r, WS_OVERLAPPEDWINDOW, FALSE);
    SetWindowPos(w, NULL, 0, 0, r.right - r.left, r.bottom - r.top, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);
}
void bgame_vkt_minimize(void* w, uint32_t on) { ShowWindow(w, on ? SW_SHOWMINNOACTIVE : SW_SHOWNOACTIVATE); }
// What the screen shows there: 0xRRGGBB.
uint32_t bgame_vkt_pixel(void* w, int32_t x, int32_t y) {
    POINT p = { x, y };
    ClientToScreen(w, &p);
    HDC dc = GetDC(NULL);
    COLORREF c = GetPixel(dc, p.x, p.y);
    ReleaseDC(NULL, dc);
    return (uint32_t)GetRValue(c) << 16 | (uint32_t)GetGValue(c) << 8 | GetBValue(c);
}
void bgame_vkt_sleep(uint32_t ms) { Sleep(ms); }
typedef struct { uint32_t type; const void* next; uint32_t flags; HINSTANCE module; HWND window; } OnWindow;
typedef int32_t(CALL* CreateOnWindow)(void*, const OnWindow*, const void*, void**);
void* bgame_vkt_surface(void* instance, void* w) {
    CreateOnWindow make = (CreateOnWindow)bgame_vkt_loader()(instance, "vkCreateWin32SurfaceKHR");
    OnWindow info = { 1000009000, NULL, 0, GetModuleHandleA(NULL), w };
    void* made = NULL;
    return make && make(instance, &info, NULL, &made) == 0 ? made : NULL;
}
#else
// The Linux package has windows. Here only the surface without one is tried.
void* bgame_vkt_open(int32_t width, int32_t height) { (void)width; (void)height; return NULL; }
void bgame_vkt_close(void* w) { (void)w; }
void bgame_vkt_pump(void* w) { (void)w; }
void bgame_vkt_resize(void* w, int32_t width, int32_t height) { (void)w; (void)width; (void)height; }
void bgame_vkt_minimize(void* w, uint32_t on) { (void)w; (void)on; }
uint32_t bgame_vkt_pixel(void* w, int32_t x, int32_t y) { (void)w; (void)x; (void)y; return 0; }
void bgame_vkt_sleep(uint32_t ms) { (void)ms; }
void* bgame_vkt_surface(void* instance, void* w) { (void)instance; (void)w; return NULL; }
#endif
