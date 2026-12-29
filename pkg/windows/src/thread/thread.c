// The place of the thread that calls, one call each.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <avrt.h>
#include <stdint.h>

HANDLE bgame_thread_class_enter(void) { return AvSetMmThreadCharacteristicsW(L"Pro Audio", &(DWORD){0}); }
int32_t bgame_thread_class_leave(HANDLE class) { return AvRevertMmThreadCharacteristics(class); }
// INT32_MAX: it failed.
int32_t bgame_thread_priority(void) { return GetThreadPriority(GetCurrentThread()); }
int32_t bgame_thread_set_priority(int32_t priority) { return SetThreadPriority(GetCurrentThread(), priority); }
uint32_t bgame_thread_last_error(void) { return GetLastError(); }
