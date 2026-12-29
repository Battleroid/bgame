// The three things Vulkan needs of Windows. Its types are written out, so that nobody needs its headers to build this.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdint.h>

typedef void (*Function)(void);
typedef Function (WINAPI *Loader)(void* instance, const char* name);
// VkWin32SurfaceCreateInfoKHR
typedef struct { int32_t type; const void* next; uint32_t flags; HINSTANCE instance; HWND window; } SurfaceInfo;
typedef int32_t (WINAPI *CreateSurface)(void* instance, const SurfaceInfo* info, const void* allocator, uint64_t* surface);

HMODULE bgame_win_vk_open(void) { return LoadLibraryExW(L"vulkan-1.dll", NULL, LOAD_LIBRARY_SEARCH_DEFAULT_DIRS); }
void bgame_win_vk_close(HMODULE m) { FreeLibrary(m); }
Loader bgame_win_vk_loader(HMODULE m) { return (Loader)(void*)GetProcAddress(m, "vkGetInstanceProcAddr"); }
// 0 when it was refused.
uint64_t bgame_win_vk_surface(Loader loader, void* instance, HWND window) {
    CreateSurface create = (CreateSurface)loader(instance, "vkCreateWin32SurfaceKHR");
    uint64_t surface = 0;
    SurfaceInfo info = { 1000009000, NULL, 0, GetModuleHandleW(NULL), window }; // VK_STRUCTURE_TYPE_WIN32_SURFACE_CREATE_INFO_KHR
    return create && create(instance, &info, NULL, &surface) == 0 ? surface : 0;
}
