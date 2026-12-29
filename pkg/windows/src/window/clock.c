// Time, one call each.
#define WIN32_LEAN_AND_MEAN
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <stdint.h>

uint64_t bgame_win_ticks(void) { LARGE_INTEGER t; QueryPerformanceCounter(&t); return (uint64_t)t.QuadPart; }
uint64_t bgame_win_tick_rate(void) { LARGE_INTEGER t; QueryPerformanceFrequency(&t); return (uint64_t)t.QuadPart; }
// NULL before Windows 10 1803.
HANDLE bgame_win_timer(void) { return CreateWaitableTimerExW(NULL, NULL, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, TIMER_MODIFY_STATE | SYNCHRONIZE); }
void bgame_win_timer_close(HANDLE timer) { CloseHandle(timer); }
// In steps of 100 ns.
bool bgame_win_timer_wait(HANDLE timer, uint64_t steps) {
    LARGE_INTEGER due = { .QuadPart = -(LONGLONG)steps };
    return SetWaitableTimer(timer, &due, 0, NULL, NULL, FALSE) && WaitForSingleObject(timer, INFINITE) == WAIT_OBJECT_0;
}
void bgame_win_pause(void) { YieldProcessor(); }
