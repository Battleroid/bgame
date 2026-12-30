// What the kernel and the C library give: time, a wake-up for a thread, the files of gamepads, and Vulkan's loader. Each
// function is there for one call: what comes with it only opens it or puts its arguments together.
#define _GNU_SOURCE
#include <dirent.h>
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/eventfd.h>
#include <sys/inotify.h>
#include <sys/ioctl.h>
#include <sys/prctl.h>
#include <sys/socket.h>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

// Why the last library or function in one wasn't there. A copy, for any later dlsym frees the text, one of Blood's too.
void bgame_linux_library_words(char* out, size_t len) {
  const char* words = dlerror();
  snprintf(out, len, "%s", words ? words : "");
}
const char* bgame_linux_variable(const char* name) { return getenv(name); }
uint32_t bgame_linux_process(void) { return (uint32_t)getpid(); }
int64_t bgame_linux_program(char* out, size_t len) { return readlink("/proc/self/exe", out, len); }
int32_t bgame_linux_machine(char* out, size_t len) { return gethostname(out, len); }

// --- Time ------------------------------------------------------------------------------------

uint64_t bgame_linux_now(void) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  return (uint64_t)t.tv_sec * 1000000000u + (uint64_t)t.tv_nsec;
}
int32_t bgame_linux_sleep_until(uint64_t ns) {
  struct timespec t = {.tv_sec = (time_t)(ns / 1000000000u), .tv_nsec = (long)(ns % 1000000000u)};
  return clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &t, NULL);
}
// How much later than asked the kernel may wake this thread, so that several wake at once.
int32_t bgame_linux_slack(void) { return prctl(PR_GET_TIMERSLACK); }
int32_t bgame_linux_set_slack(uint64_t ns) { return prctl(PR_SET_TIMERSLACK, ns); }

// --- Files -----------------------------------------------------------------------------------

void bgame_linux_close(int32_t file) { close(file); }
// How many bytes, 0 at the end, or errno below 0.
int64_t bgame_linux_read(int32_t file, uint8_t* out, size_t len) {
  ssize_t got = read(file, out, len);
  return got < 0 ? -errno : got;
}
int32_t bgame_linux_ask(int32_t file, uint32_t request, uint8_t* out, size_t len) {
  (void)len;  // it is part of the request's number
  return ioctl(file, request, out);
}
DIR* bgame_linux_folder(const char* path) { return opendir(path); }
const char* bgame_linux_folder_next(DIR* folder) {
  const struct dirent* e = readdir(folder);
  return e ? e->d_name : NULL;
}
int32_t bgame_linux_open(DIR* folder, const char* name) { return openat(dirfd(folder), name, O_RDONLY | O_NONBLOCK | O_CLOEXEC); }
void bgame_linux_folder_again(DIR* folder) { rewinddir(folder); }
void bgame_linux_folder_close(DIR* folder) { closedir(folder); }
int32_t bgame_linux_watch(void) { return inotify_init1(IN_NONBLOCK | IN_CLOEXEC); }
int32_t bgame_linux_watch_add(int32_t watch, const char* path, uint32_t what) { return inotify_add_watch(watch, path, what); }

// --- A wake-up -------------------------------------------------------------------------------

int32_t bgame_linux_bell(void) { return eventfd(0, EFD_NONBLOCK | EFD_CLOEXEC); }
int32_t bgame_linux_bell_ring(int32_t bell) { return eventfd_write(bell, 1); }
int32_t bgame_linux_bell_wait(int32_t bell, int32_t timeout_ms) { return poll(&(struct pollfd){.fd = bell, .events = POLLIN}, 1, timeout_ms); }
int32_t bgame_linux_bell_clear(int32_t bell) { return eventfd_read(bell, &(eventfd_t){0}); }

// --- The way back ----------------------------------------------------------------------------

// The X server keeps a mode when the program that chose it dies. So a process of its own waits for that end, however it
// comes, and then sends the server what it was told last. It is a copy of a program with threads, so between fork and
// _exit it may only make system calls. This is the one thing here that is more than a call.
static void wait_for_the_end(int told, int server) {
  char last[1024], answer[64];
  ssize_t have = 0, got;
  setsid();
  prctl(PR_SET_NAME, "bgame-screen");
  for (int s = 1; s < 32; s++) signal(s, SIG_IGN);
  // Nothing else of the game may stay open because of this: only 0 and 1 are left.
  told = fcntl(told, F_DUPFD, 10), server = fcntl(server, F_DUPFD, 10);
  if (told < 0 || server < 0 || dup2(told, 0) < 0 || dup2(server, 1) < 0) _exit(1);
  if (syscall(SYS_close_range, 2, ~0u, 0)) for (int f = 2; f < 65536; f++) close(f);
  // A message of one byte: nothing is to be done.
  while ((got = read(0, last, sizeof last)) > 0 || (got < 0 && errno == EINTR)) if (got > 0) have = got;
  if (have > 1 && write(1, last, (size_t)have) == have && poll(&(struct pollfd){.fd = 1, .events = POLLIN}, 1, 2000) > 0)
    (void)!read(1, answer, sizeof answer);
  _exit(0);
}
// Gives the socket to tell it by, or -1. `server` is a connection that nobody else uses.
int32_t bgame_linux_guard(int32_t server, int32_t* child) {
  int ends[2];
  if (socketpair(AF_UNIX, SOCK_SEQPACKET | SOCK_CLOEXEC, 0, ends)) return -1;
  *child = fork();
  if (*child == 0) wait_for_the_end(ends[1], server);
  close(ends[1]);
  if (*child > 0) return ends[0];
  close(ends[0]);
  return -1;
}
bool bgame_linux_guard_tell(int32_t told, const uint8_t* bytes, size_t len) { return send(told, bytes, len, MSG_NOSIGNAL) == (ssize_t)len; }
void bgame_linux_guard_end(int32_t told, int32_t child) { close(told); waitpid(child, NULL, 0); }

// --- Vulkan ----------------------------------------------------------------------------------

#ifdef BGAME_SYSTEM_HEADERS
#include <xcb/xcb.h>
#include <vulkan/vulkan_core.h>
#include <vulkan/vulkan_xcb.h>
#else
typedef struct VkInstance_T* VkInstance;
typedef struct VkSurfaceKHR_T* VkSurfaceKHR;
typedef struct xcb_connection_t xcb_connection_t;
typedef enum { VK_SUCCESS = 0, VK_ERROR_EXTENSION_NOT_PRESENT = -7 } VkResult;
typedef enum { VK_STRUCTURE_TYPE_XCB_SURFACE_CREATE_INFO_KHR = 1000005000 } VkStructureType;
typedef struct {
  VkStructureType sType;
  const void* pNext;
  uint32_t flags;
  xcb_connection_t* connection;
  uint32_t window;
} VkXcbSurfaceCreateInfoKHR;
typedef void (*PFN_vkVoidFunction)(void);
typedef PFN_vkVoidFunction (*PFN_vkGetInstanceProcAddr)(VkInstance instance, const char* name);
typedef VkResult (*PFN_vkCreateXcbSurfaceKHR)(VkInstance instance, const VkXcbSurfaceCreateInfoKHR* info, const void* allocator,
                                             VkSurfaceKHR* surface);
#endif
_Static_assert(sizeof(VkXcbSurfaceCreateInfoKHR) == 40 && offsetof(VkXcbSurfaceCreateInfoKHR, connection) == 24 &&
                   offsetof(VkXcbSurfaceCreateInfoKHR, window) == 32,
               "as in vulkan_xcb.h");

PFN_vkGetInstanceProcAddr bgame_linux_vulkan(const char* file) {
  void* lib = dlopen(file, RTLD_NOW | RTLD_LOCAL);
  return lib ? (PFN_vkGetInstanceProcAddr)dlsym(lib, "vkGetInstanceProcAddr") : NULL;
}
VkSurfaceKHR bgame_linux_vulkan_surface(PFN_vkGetInstanceProcAddr loader, VkInstance instance, xcb_connection_t* c, uint32_t window,
                                        int32_t* result) {
  PFN_vkCreateXcbSurfaceKHR create = (PFN_vkCreateXcbSurfaceKHR)loader(instance, "vkCreateXcbSurfaceKHR");
  VkXcbSurfaceCreateInfoKHR info = {.sType = VK_STRUCTURE_TYPE_XCB_SURFACE_CREATE_INFO_KHR, .connection = c, .window = window};
  VkSurfaceKHR surface = NULL;
  *result = create ? create(instance, &info, NULL, &surface) : VK_ERROR_EXTENSION_NOT_PRESENT;
  return surface;
}
