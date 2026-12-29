// The least of a system that Vulkan needs without a window, and what a user does to one: resize it, minimize it, look at it.
#include "faults.h"
#include <string.h>

#if defined(_WIN32)
  #define WIN32_LEAN_AND_MEAN
  #include <windows.h>
static Loader system_loader(void) {
    HMODULE lib = LoadLibraryA("vulkan-1.dll");
    if (!lib) return NULL;
    return (Loader)(void*)GetProcAddress(lib, "vkGetInstanceProcAddr");
}
#else
  #include <dlfcn.h>
static Loader system_loader(void) {
    void* lib = dlopen("libvulkan.so.1", RTLD_NOW);
    if (!lib) return NULL;
    return (Loader)dlsym(lib, "vkGetInstanceProcAddr");
}
#endif

static uint32_t faulty;
Loader bgame_vkt_loader(void) { return faulty ? through_faults(system_loader()) : system_loader(); }
// The call number `at` fails from here on with `error`, and what is made and destroyed is counted. 0: no more of that.
void bgame_vkt_fail(uint32_t at, int32_t error) { faulty = at; faults_reset(at, error); }

typedef struct { uint32_t type; const void* next; uint32_t flags; } Headless;
typedef int32_t(CALL* CreateHeadless)(void*, const Headless*, const void*, void**);
void* bgame_vkt_headless(void* instance) {
    CreateHeadless make = (CreateHeadless)bgame_vkt_loader()(instance, "vkCreateHeadlessSurfaceEXT");
    Headless info = { 1000256000, NULL, 0 };
    void* made = NULL;
    return make && make(instance, &info, NULL, &made) == 0 ? made : NULL;
}

typedef struct { char name[256]; uint32_t version; } Extension;
typedef int32_t(CALL* ListExtensions)(const char*, uint32_t*, Extension*);
// Whether any driver here has that surface.
uint32_t bgame_vkt_has_headless(void) {
    Loader load = system_loader();
    ListExtensions list = load ? (ListExtensions)load(NULL, "vkEnumerateInstanceExtensionProperties") : NULL;
    static Extension all[256];
    uint32_t n = 256;
    if (!list || list(NULL, &n, all) < 0) return 0;
    for (uint32_t i = 0; i < n; i++) if (strcmp(all[i].name, "VK_EXT_headless_surface") == 0) return 1;
    return 0;
}

#if defined(_WIN32)
typedef struct { uint32_t type; const void* next; uint32_t flags; void* instance; void* window; } Win32Surface;
typedef int32_t(CALL* CreateWin32)(void*, const Win32Surface*, const void*, void**);
void* bgame_vkt_surface_of(void* instance, void* w) {
    CreateWin32 make = (CreateWin32)bgame_vkt_loader()(instance, "vkCreateWin32SurfaceKHR");
    Win32Surface info = { 1000009000, NULL, 0, GetModuleHandleA(NULL), w };
    void* made = NULL;
    return make && make(instance, &info, NULL, &made) == 0 ? made : NULL;
}
// Windows leaves a program that was started from another one behind that one, and then its pixels can't be seen.
void bgame_vkt_put_on_top(void* w) { SetWindowPos(w, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE); }
void bgame_vkt_resize(void* w, int32_t width, int32_t height) {
    RECT r = { 0, 0, width, height };
    AdjustWindowRectExForDpi(&r, (DWORD)GetWindowLongPtrA(w, GWL_STYLE), FALSE, (DWORD)GetWindowLongPtrA(w, GWL_EXSTYLE), GetDpiForWindow(w));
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
#endif
