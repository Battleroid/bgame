// What only C can do for a window: its procedure, and the thread that Windows wants for it. The procedure puts
// messages into a ring that Blood empties (`desk.blood`) and answers those that can't wait for that.
// The program's own thread calls nothing of Windows in a frame: every such call can wait for a lock that a program without
// its turn holds (`docs/guide/windows.md`, which has the exceptions, too). Below it, one short function for each call.
#define UNICODE
#define WIN32_LEAN_AND_MEAN
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <xinput.h>
#include <process.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

// The messages of our own: `desk.blood` has them too.
enum { ROOM = 8192, HOLD = WM_APP, LET_GO, COVER, FILLED, SCREENS, LOOK, MARK, TURN, END, WANT, SEE, LOST, NO_FOCUS = -1 };

enum { GONE, FRONT, QUIET, LARGE, UNSAID };

typedef struct { uint32_t id, time; uint64_t w; int64_t l; } Message;
// A screen, by the name Windows calls with, and what it should show. `width` 0: as it is.
typedef struct { wchar_t device[32]; uint32_t width, height, rate; } Wish;

typedef struct {
    // Written by the window's thread before `ready`, and never again.
    HWND hwnd;
    HANDLE thread, ready, turn, turns;
    HDESK desktop;
    DWORD error, style;
    const wchar_t* title;
    // The window's thread alone: which capture holds the cursor, or 0. A number, so that a late message about an
    // earlier one can't end it.
    uint32_t held;
    // Where the cursor was before that, and where it is held.
    POINT from, middle;
    // It keeps to its whole screen, because the program said so.
    BOOL fills;
    // Whether it was last seen to cover its screen, or -1: a minimized window doesn't say.
    int full;
    // How the program wants it: `GONE`, `FRONT`, `LARGE` for maximized, or `QUIET`, which takes the focus from nobody,
    // or `UNSAID`. And the last capture that is over by that, and how the cursor looks. `TURN` makes it so.
    uint32_t shown, ended, shape;
    // The window's thread alone: the screen it lies over, if the program named one, whether it wants that to change its mode, and
    // whether it has done so. The screen is given back by this thread and not by the program, which may hang.
    Wish wish;
    BOOL focus, wants, has;
    // The program is on its way from one mode to another, until its MARK: a frame now says nothing.
    BOOL turning;
    // For tests: no screen is changed, and `stage` is what it seems to show.
    BOOL rehearses;
    Wish stage;
    // The ring: `head` is written by the window's thread, `tail` by the one that takes.
    _Alignas(64) uint32_t head;
    _Alignas(64) uint32_t tail;
    _Alignas(64) uint32_t lost;
    Message ring[ROOM];
} Window;

static void push(Window* w, uint32_t id, uint64_t wp, int64_t lp) {
    uint32_t head = w->head;
    if (head - __atomic_load_n(&w->tail, __ATOMIC_ACQUIRE) == ROOM) { __atomic_fetch_add(&w->lost, 1, __ATOMIC_RELEASE); return; }
    w->ring[head % ROOM] = (Message){ id, (uint32_t)GetMessageTime(), wp, lp };
    __atomic_store_n(&w->head, head + 1, __ATOMIC_RELEASE);
}
static DEVMODEW as_mode(const Wish* n) {
    return (DEVMODEW){ .dmSize = sizeof(DEVMODEW), .dmFields = DM_PELSWIDTH | DM_PELSHEIGHT | DM_BITSPERPEL | (n->rate > 1 ? DM_DISPLAYFREQUENCY : 0),
                       .dmPelsWidth = n->width, .dmPelsHeight = n->height, .dmBitsPerPel = 32, .dmDisplayFrequency = n->rate };
}
// CDS_FULLSCREEN: nothing is written down, and Windows takes it back itself when the program dies.
static LONG change(Window* w, const Wish* n) {
    if (w->rehearses) { w->stage = *n; return 0; }
    DEVMODEW m = as_mode(n);
    return ChangeDisplaySettingsExW(n->device, &m, NULL, CDS_FULLSCREEN, NULL);
}
static void change_back(Window* w) {
    w->has = FALSE;
    if (w->rehearses) w->stage = (Wish){ 0 };
    else ChangeDisplaySettingsExW(w->wish.device, NULL, NULL, CDS_FULLSCREEN, NULL);
}
static BOOL shows(Window* w, const wchar_t* device, Wish* out) {
    DEVMODEW m = { .dmSize = sizeof m };
    if (w->rehearses && w->stage.device[0]) { *out = w->stage; return w->stage.width != 0; }
    if (!EnumDisplaySettingsW(device, ENUM_CURRENT_SETTINGS, &m)) return FALSE;
    *out = (Wish){ .width = m.dmPelsWidth, .height = m.dmPelsHeight, .rate = m.dmDisplayFrequency };
    return m.dmPelsWidth != 0;
}
// The program's wish is over, and it's told.
static void lose(Window* w) { w->has = w->wants = FALSE; w->wish = (Wish){ 0 }; push(w, LOST, 0, 0); }
static void drop(Window* w) { if (w->has) change_back(w); w->wants = FALSE; w->wish = (Wish){ 0 }; }

// With the time in ticks: what a pad said is compared with it.
static void push_focus(Window* w) { LARGE_INTEGER now; QueryPerformanceCounter(&now); push(w, WM_SETFOCUS, 0, now.QuadPart); }

static BOOL raw_mouse(HWND h, BOOL on) {
    return RegisterRawInputDevices(&(RAWINPUTDEVICE){ 1, 2, on ? 0 : RIDEV_REMOVE, on ? h : NULL }, 1, sizeof(RAWINPUTDEVICE));
}
static void let_go(Window* w) { w->held = 0; ClipCursor(NULL); raw_mouse(w->hwnd, FALSE); }

static HCURSOR shape_of(Window* w) {
    uint32_t shape = __atomic_load_n(&w->shape, __ATOMIC_ACQUIRE);
    return LoadCursorW(NULL, shape == 1 ? IDC_HAND : shape == 2 ? IDC_IBEAM : IDC_ARROW);
}

static void give_back(Window* w) {
    let_go(w);
    SetCursorPos(w->from.x, w->from.y);
    SetCursor(shape_of(w));
}

// One pixel in the middle: from there no edge, corner or other window is in reach. The clip alone moves the cursor
// only when the mouse moves next.
static BOOL hold(Window* w, HWND h) {
    RECT r;
    if (!GetClientRect(h, &r)) return FALSE;
    POINT p = { r.right / 2, r.bottom / 2 };
    return ClientToScreen(h, &p) && ClipCursor(&(RECT){ p.x, p.y, p.x + 1, p.y + 1 }) && SetCursorPos(p.x, p.y)
        // Not always there: the middle of the window may be on no screen.
        && GetCursorPos(&w->middle);
}

// Fits a window without a frame to the screen the program chose, or else to the one it's on.
static uint32_t cover(Window* w, HWND h) {
    MONITORINFO m = { .cbSize = sizeof m };
    if (IsIconic(h) || !(GetWindowLongPtrW(h, GWL_STYLE) & WS_POPUP)) return 0;
    DEVMODEW s = { .dmSize = sizeof s };
    POINT p;
    BOOL chosen = w->wish.device[0] && EnumDisplaySettingsW(w->wish.device, ENUM_CURRENT_SETTINGS, &s) && s.dmPelsWidth;
    if (chosen) p = (POINT){ s.dmPosition.x, s.dmPosition.y };
    return GetMonitorInfoW(chosen ? MonitorFromPoint(p, MONITOR_DEFAULTTONEAREST) : MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST), &m)
        && SetWindowPos(h, NULL, m.rcMonitor.left, m.rcMonitor.top, m.rcMonitor.right - m.rcMonitor.left, m.rcMonitor.bottom - m.rcMonitor.top,
                        SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED) ? 0 : GetLastError();
}

// Whether the window covers its screen without a frame, or -1. Whoever gave it a frame ended what the program wanted.
static int is_full(Window* w, HWND h) {
    RECT r;
    MONITORINFO m = { .cbSize = sizeof m };
    if (IsIconic(h) || !GetWindowRect(h, &r) || !GetMonitorInfoW(MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST), &m)) return -1;
    BOOL framed = (GetWindowLongPtrW(h, GWL_STYLE) & WS_CAPTION) == WS_CAPTION;
    if (framed) { w->fills = FALSE; if (!w->turning) drop(w); }
    return !framed && EqualRect(&r, &m.rcMonitor);
}
static void look_full(Window* w, HWND h) {
    int full = is_full(w, h);
    if (full >= 0 && full != w->full) { w->full = full; push(w, FILLED, full, 0); }
}
// With how it is now, so that nothing that happened before the mark is missed. Above the number: no screen is chosen.
static void mark(Window* w, HWND h, WPARAM number) {
    w->turning = FALSE;
    w->full = is_full(w, h);
    push(w, MARK, number | (uint64_t)!w->wish.device[0] << 32, w->full);
}

// Takes the screen when the window has the focus, and gives it back when not. Without it the window would lie over a desktop
// that is larger or smaller, so it is minimized.
static void see(Window* w, HWND h) {
    BOOL there = IsWindowVisible(h) && !IsIconic(h), should = w->wants && w->focus && there;
    if (should == w->has) return;
    if (!should) {
        change_back(w);
        if (there) ShowWindow(h, SW_SHOWMINNOACTIVE);
    } else if (change(w, &w->wish)) lose(w);
    else w->has = TRUE;
    if (w->fills) cover(w, h);
}
// The screen is gone, or somebody else changed its mode. Windows may round a rate.
static void look_wish(Window* w) {
    Wish now;
    if (!w->wish.device[0]) return;
    BOOL there = shows(w, w->wish.device, &now);
    if (there && !w->has) return;
    if (!there || now.width != w->wish.width || now.height != w->wish.height || (w->wish.rate > 1 && now.rate + 1 - w->wish.rate > 2)) lose(w);
}
// Answers what `ChangeDisplaySettingsEx` says, and unless that is 0 all stays as it is.
static LONG want(Window* w, HWND h, const Wish* n) {
    BOOL wants = n->width != 0, now = wants && w->focus && IsWindowVisible(h) && !IsIconic(h), had = w->has;
    Wish before = w->wish;
    // What Windows tells of meanwhile is about this.
    w->has = FALSE;
    LONG said = now ? change(w, n) : 0;
    if (said) { w->has = had; return said; }
    if (had && (!now || wcscmp(before.device, n->device))) {
        Wish stage = w->stage;
        change_back(w);
        if (now) w->stage = stage;
    }
    w->wish = *n;
    w->wants = wants;
    w->has = now;
    w->turning = n->device[0] != 0;
    return 0;
}

static void push_screens(Window* w) {
    push(w, SCREENS, MAKELONG(GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN)), MAKELONG(GetSystemMetrics(SM_CXVIRTUALSCREEN), GetSystemMetrics(SM_CYVIRTUALSCREEN)));
}

// The first Shift of two that goes up isn't told. So after one goes down both are asked for until one is up, and that is
// said: the program knows if it's news.
static void CALLBACK ask_shifts(HWND h, UINT id, UINT_PTR timer, DWORD time) {
    (void)id; (void)time;
    BOOL left = GetAsyncKeyState(VK_LSHIFT) < 0, right = GetAsyncKeyState(VK_RSHIFT) < 0;
    if (left && right) return;
    KillTimer(h, timer);
    Window* w = (Window*)GetWindowLongPtrW(h, GWLP_USERDATA);
    if (!left) push(w, WM_KEYUP, VK_SHIFT, 0x2A << 16);
    if (!right) push(w, WM_KEYUP, VK_SHIFT, 0x36 << 16);
}

static LRESULT CALLBACK proc(HWND h, UINT id, WPARAM wp, LPARAM lp) {
    if (id == WM_NCCREATE) SetWindowLongPtrW(h, GWLP_USERDATA, (LONG_PTR)((CREATESTRUCTW*)lp)->lpCreateParams);
    Window* w = (Window*)GetWindowLongPtrW(h, GWLP_USERDATA);
    if (!w) return DefWindowProcW(h, id, wp, lp);
    switch (id) {
    case WM_SETFOCUS: push_focus(w); w->focus = TRUE; PostMessageW(h, SEE, 0, 0); break;
    case WM_MOUSEACTIVATE: case WM_CHAR:
        push(w, id, wp, lp);
        break;
    // A key that a program sent instead of a keyboard may have no place, only a name. The upper half has room for what
    // Windows makes of it.
    case WM_KEYDOWN: case WM_KEYUP: case WM_SYSKEYDOWN: case WM_SYSKEYUP:
        push(w, id, wp, (int64_t)((uint32_t)lp | (lp & 0xFF0000 ? 0 : (uint64_t)MapVirtualKeyW((UINT)wp, MAPVK_VK_TO_VSC_EX) << 32)));
        // The timer waits until no message is left. And not for each repeat, or it would never come.
        if ((id == WM_KEYDOWN || id == WM_SYSKEYDOWN) && wp == VK_SHIFT && !(lp & 1 << 30)) SetTimer(h, 1, 10, ask_shifts);
        break;
    case WM_SIZE: case WM_MOVE: case WM_STYLECHANGED: case WM_DISPLAYCHANGE:
        if (id == WM_SIZE) push(w, id, wp, lp);
        if (id == WM_DISPLAYCHANGE) { push_screens(w); look_wish(w); }
        if (id == WM_SIZE && w->wants) PostMessageW(h, SEE, 0, 0);
        if (w->held) hold(w, h);
        if (w->fills) cover(w, h);
        look_full(w, h);
        break;
    // The second button that goes down moves the capture from this window to itself.
    case WM_CAPTURECHANGED:
        if ((HWND)lp != h) push(w, id, wp, lp);
        return 0;
    // Something else let the cursor out of the middle, such as the screen that asks for a password.
    case WM_MOUSEMOVE: {
        POINT p = { (short)LOWORD(lp), (short)HIWORD(lp) };
        push(w, id, wp, lp);
        if (w->held && ClientToScreen(h, &p) && (p.x != w->middle.x || p.y != w->middle.y)) hold(w, h);
        return 0;
    }
    case WM_MOUSEWHEEL: case WM_MOUSEHWHEEL: case WM_CLOSE:
        push(w, id, wp, lp);
        return 0;
    // The capture brings the `Up` of a button that is let go outside of the window.
    case WM_LBUTTONDOWN: case WM_RBUTTONDOWN: case WM_MBUTTONDOWN: case WM_XBUTTONDOWN:
        push(w, id, wp, lp);
        SetCapture(h);
        return id == WM_XBUTTONDOWN;
    case WM_LBUTTONUP: case WM_RBUTTONUP: case WM_MBUTTONUP: case WM_XBUTTONUP:
        push(w, id, wp, lp);
        if (!(wp & (MK_LBUTTON | MK_RBUTTON | MK_MBUTTON | MK_XBUTTON1 | MK_XBUTTON2))) ReleaseCapture();
        return id == WM_XBUTTONUP;
    // The person gets the cursor back here, also when the program hangs and never takes the message.
    case WM_KILLFOCUS:
        push(w, id, wp, w->held);
        if (w->held) let_go(w);
        w->focus = FALSE;
        // Not at once: Windows is in the middle of giving the focus to another window.
        PostMessageW(h, SEE, 0, 0);
        break;
    case WM_SETCURSOR:
        if (LOWORD(lp) != HTCLIENT) break;
        SetCursor(w->held ? NULL : shape_of(w));
        return TRUE;
    case WM_INPUT: {
        RAWINPUT raw;
        UINT size = sizeof raw;
        if (GetRawInputData((HRAWINPUT)lp, RID_INPUT, &raw, &size, sizeof raw.header) != (UINT)-1 && raw.header.dwType == RIM_TYPEMOUSE)
            push(w, id, raw.data.mouse.usFlags, (int64_t)(((uint64_t)(uint32_t)raw.data.mouse.lLastY << 32) | (uint32_t)raw.data.mouse.lLastX));
        break;
    }
    // No limit for a window that is as large inside as its screen.
    case WM_GETMINMAXINFO: ((MINMAXINFO*)lp)->ptMaxTrackSize = (POINT){ 32767, 32767 }; return 0;
    case WM_DPICHANGED: {
        const RECT* r = (const RECT*)lp;
        push(w, id, wp, 0);
        SetWindowPos(h, NULL, r->left, r->top, r->right - r->left, r->bottom - r->top, SWP_NOZORDER | SWP_NOACTIVATE);
        return 0;
    }
    // Alt and F10 are keys like the others, and don't open a menu that isn't there.
    case WM_SYSCOMMAND:
        if ((wp & 0xFFF0) == SC_KEYMENU) return 0;
        break;
    case HOLD:
        if (GetFocus() != h) return NO_FOCUS;
        if ((!w->held && !GetCursorPos(&w->from)) || !raw_mouse(h, TRUE) || !hold(w, h)) {
            DWORD error = GetLastError();
            let_go(w);
            return error ? error : ERROR_GEN_FAILURE;
        }
        w->held = (uint32_t)wp;
        SetCursor(NULL);
        return 0;
    case LET_GO:
        if (!w->held || w->held != wp) return FALSE;
        give_back(w);
        return TRUE;
    case COVER: {
        uint32_t error = cover(w, h);
        w->fills = !error;
        return error;
    }
    // What the program did itself is over: from here on it is somebody else.
    case MARK: mark(w, h, wp); return 0;
    // Everything, after messages were lost.
    case LOOK: {
        RECT r;
        push(w, WM_DPICHANGED, GetDpiForWindow(h), 0);
        if (GetClientRect(h, &r)) push(w, WM_SIZE, IsIconic(h) ? SIZE_MINIMIZED : SIZE_RESTORED, MAKELPARAM(r.right, r.bottom));
        push_screens(w);
        mark(w, h, wp);
        if (GetFocus() == h) push_focus(w);
        return 0;
    }
    // Whatever was asked for last counts, and only if it isn't so already. So it doesn't matter how often these come, or
    // in which order.
    case TURN: {
        uint32_t shown = __atomic_load_n(&w->shown, __ATOMIC_ACQUIRE);
        if (w->held && w->held == __atomic_load_n(&w->ended, __ATOMIC_ACQUIRE)) give_back(w);
        POINT p;
        // The mouse need not move for the cursor to change.
        if (!w->held && GetCursorPos(&p) && WindowFromPoint(p) == h && DefWindowProcW(h, WM_NCHITTEST, 0, MAKELPARAM(p.x, p.y)) == HTCLIENT) SetCursor(shape_of(w));
        if (shown == UNSAID || (shown != GONE) == (IsWindowVisible(h) != 0)) return 0;
        if (shown == GONE) { if (w->has) change_back(w); ShowWindow(h, SW_HIDE); }
        else if (shown == LARGE) ShowWindow(h, SW_MAXIMIZE);
        else if (IsIconic(h)) ShowWindow(h, shown == QUIET ? SW_SHOWNOACTIVATE : SW_RESTORE);
        else SetWindowPos(h, HWND_TOP, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW | (shown == QUIET ? SWP_NOACTIVATE | SWP_NOZORDER : 0));
        return 0;
    }
    case WANT: return want(w, h, (const Wish*)lp);
    case SEE: see(w, h); return 0;
    case END: DestroyWindow(h); return 0;
    case WM_DESTROY:
        drop(w);
        if (w->held) give_back(w);
        PostQuitMessage(0);
        return 0;
    }
    return DefWindowProcW(h, id, wp, lp);
}

static DWORD WINAPI run(void* p) {
    Window* w = p;
    SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    // On the desktop of the one who opens it, and not on the first of the program.
    if (SetThreadDesktop(w->desktop)) w->hwnd = CreateWindowExW(0, L"bgame", w->title, w->style, CW_USEDEFAULT, CW_USEDEFAULT, CW_USEDEFAULT, CW_USEDEFAULT, NULL, NULL, GetModuleHandleW(NULL), w);
    BOOL made = w->hwnd != NULL;
    if (!made) w->error = GetLastError();
    SetEvent(w->ready);
    MSG m;
    while (made && GetMessageW(&m, NULL, 0, 0) > 0) { TranslateMessage(&m); DispatchMessageW(&m); }
    return 0;
}

// Even to post a message can take milliseconds. So a thread of Windows' own that waits for `turn` does it.
static void CALLBACK post_turn(void* h, BOOLEAN late) { (void)late; while (!PostMessageW(h, TURN, 0, 0) && GetLastError() == ERROR_NOT_ENOUGH_QUOTA) Sleep(1); }

static uint32_t failed(BOOL ok) { return ok ? 0 : GetLastError(); }

uint32_t bgame_win_register(void) {
    return failed(RegisterClassExW(&(WNDCLASSEXW){
        .cbSize = sizeof(WNDCLASSEXW), .lpfnWndProc = proc, .hInstance = GetModuleHandleW(NULL), .lpszClassName = L"bgame",
        .hCursor = LoadCursorW(NULL, IDC_ARROW), .hIcon = LoadIconW(NULL, IDI_APPLICATION), .hbrBackground = GetStockObject(BLACK_BRUSH) }) != 0);
}

void bgame_win_finish(Window* w) {
    if (w->turns) UnregisterWaitEx(w->turns, INVALID_HANDLE_VALUE);
    if (w->turn) CloseHandle(w->turn);
    if (w->hwnd) SendMessageW(w->hwnd, END, 0, 0);
    if (w->thread) { WaitForSingleObject(w->thread, INFINITE); CloseHandle(w->thread); }
    if (w->ready) CloseHandle(w->ready);
    _aligned_free(w);
}

// Comes back when the window is there, hidden, or with NULL and why.
Window* bgame_win_start(const wchar_t* title, uint32_t style, uint32_t* error) {
    Window* w = _aligned_malloc(sizeof *w, _Alignof(Window));
    if (!w) { *error = ERROR_OUTOFMEMORY; return NULL; }
    *w = (Window){ .title = title, .style = style, .shown = UNSAID, .desktop = GetThreadDesktop(GetCurrentThreadId()) };
    if ((w->ready = CreateEventW(NULL, FALSE, FALSE, NULL)) && (w->thread = CreateThread(NULL, 0, run, w, 0, NULL))) WaitForSingleObject(w->ready, INFINITE);
    else w->error = GetLastError();
    if (w->hwnd && (w->turn = CreateEventW(NULL, FALSE, FALSE, NULL)) && RegisterWaitForSingleObject(&w->turns, w->turn, post_turn, w->hwnd, INFINITE, WT_EXECUTEINWAITTHREAD)) return w;
    if (w->hwnd) w->error = GetLastError();
    *error = w->error;
    bgame_win_finish(w);
    return NULL;
}

uint32_t bgame_win_take(Window* w, Message* out, size_t room) {
    uint32_t tail = w->tail, n = __atomic_load_n(&w->head, __ATOMIC_ACQUIRE) - tail;
    if (n > room) n = (uint32_t)room;
    for (uint32_t i = 0; i < n; i++) out[i] = w->ring[(tail + i) % ROOM];
    __atomic_store_n(&w->tail, tail + n, __ATOMIC_RELEASE);
    return n;
}
uint32_t bgame_win_lost(Window* w) { return __atomic_exchange_n(&w->lost, 0, __ATOMIC_ACQUIRE); }

HWND bgame_win_native(Window* w) { return w->hwnd; }
uint32_t bgame_win_dpi(Window* w) { return GetDpiForWindow(w->hwnd); }
bool bgame_win_minimized(Window* w) { return IsIconic(w->hwnd); }
uint32_t bgame_win_inside(Window* w, RECT* r) { return failed(GetClientRect(w->hwnd, r)); }
uint32_t bgame_win_outside(RECT* r, uint32_t style, uint32_t dpi) { return failed(AdjustWindowRectExForDpi(r, style, FALSE, 0, dpi)); }
uint32_t bgame_win_screen(Window* w, MONITORINFO* m) { m->cbSize = sizeof *m; return failed(GetMonitorInfoW(MonitorFromWindow(w->hwnd, MONITOR_DEFAULTTONEAREST), m)); }
uint32_t bgame_win_place(Window* w, const RECT* r, uint32_t how) { return failed(SetWindowPos(w->hwnd, HWND_TOP, r->left, r->top, r->right - r->left, r->bottom - r->top, how)); }
uint32_t bgame_win_style(Window* w) { return (uint32_t)GetWindowLongPtrW(w->hwnd, GWL_STYLE); }
uint32_t bgame_win_set_style(Window* w, uint32_t style) { SetLastError(0); return SetWindowLongPtrW(w->hwnd, GWL_STYLE, style) ? 0 : GetLastError(); }
uint32_t bgame_win_placement(Window* w, WINDOWPLACEMENT* p) { p->length = sizeof *p; return failed(GetWindowPlacement(w->hwnd, p)); }
uint32_t bgame_win_set_placement(Window* w, const WINDOWPLACEMENT* p) { return failed(SetWindowPlacement(w->hwnd, p)); }
void bgame_win_restore(Window* w) { ShowWindow(w->hwnd, SW_RESTORE); }
uint32_t bgame_win_set_title(Window* w, const wchar_t* title) { return failed(SetWindowTextW(w->hwnd, title)); }
uint32_t bgame_win_send(Window* w, uint32_t id, uint64_t wp, int64_t lp) { return (uint32_t)SendMessageW(w->hwnd, id, wp, lp); }
bool bgame_win_send_for(Window* w, uint32_t id, uint32_t ms) { DWORD_PTR said; return SendMessageTimeoutW(w->hwnd, id, 0, 0, SMTO_NORMAL, ms, &said) != 0; }
// Shows and wants: 0, or a negative number of ChangeDisplaySettingsEx.
int32_t bgame_win_want(Window* w, const Wish* wish) { return (int32_t)SendMessageW(w->hwnd, WANT, 0, (LPARAM)wish); }
// The three are for tests.
bool bgame_win_has(Window* w) { return w->has; }
void bgame_win_rehearse(Window* w) { w->rehearses = TRUE; }
void bgame_win_stage(Window* w, uint32_t width, uint32_t height) {
    memcpy(w->stage.device, w->wish.device, sizeof w->wish.device);
    w->stage.width = width;
    w->stage.height = height;
    SendMessageW(w->hwnd, WM_DISPLAYCHANGE, 32, MAKELPARAM(width, height));
}

// --- Screens
bool bgame_win_adapter(uint32_t i, wchar_t device[32], uint32_t* flags) {
    DISPLAY_DEVICEW d = { .cb = sizeof d };
    if (!EnumDisplayDevicesW(NULL, i, &d, 0)) return false;
    memcpy(device, d.DeviceName, sizeof d.DeviceName);
    *flags = d.StateFlags;
    return true;
}
// Which screen hangs at which socket, as a path.
bool bgame_win_socket(const wchar_t* device, wchar_t path[128]) {
    DISPLAY_DEVICEW d = { .cb = sizeof d };
    if (!EnumDisplayDevicesW(device, 0, &d, EDD_GET_DEVICE_INTERFACE_NAME)) return false;
    memcpy(path, d.DeviceID, sizeof d.DeviceID);
    return true;
}
typedef struct { int32_t x, y; uint32_t width, height, rate, bits, flags; } Shown;
// Its mode `n`, or ENUM_CURRENT_SETTINGS, or ENUM_REGISTRY_SETTINGS for what it goes back to.
bool bgame_win_shown(const wchar_t* device, uint32_t n, Shown* out) {
    DEVMODEW m = { .dmSize = sizeof m };
    if (!EnumDisplaySettingsExW(device, n, &m, 0)) return false;
    *out = (Shown){ m.dmPosition.x, m.dmPosition.y, m.dmPelsWidth, m.dmPelsHeight, m.dmDisplayFrequency, m.dmBitsPerPel, m.dmDisplayFlags };
    return true;
}
// The screens that are on, as Windows' newer functions know them, for their names. How many.
uint32_t bgame_win_paths(DISPLAYCONFIG_PATH_INFO* out, size_t room) {
    DISPLAYCONFIG_MODE_INFO modes[64];
    UINT32 n = (UINT32)room, m = 64;
    return QueryDisplayConfig(QDC_ONLY_ACTIVE_PATHS, &n, out, &m, modes, NULL) ? 0 : n;
}
bool bgame_win_path_name(const DISPLAYCONFIG_PATH_INFO* p, wchar_t path[128], wchar_t name[64]) {
    DISPLAYCONFIG_TARGET_DEVICE_NAME t = { .header = { DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME, sizeof t, p->targetInfo.adapterId, p->targetInfo.id } };
    if (DisplayConfigGetDeviceInfo(&t.header)) return false;
    memcpy(path, t.monitorDevicePath, sizeof t.monitorDevicePath);
    memcpy(name, t.monitorFriendlyDeviceName, sizeof t.monitorFriendlyDeviceName);
    return true;
}
bool bgame_win_device(Window* w, wchar_t device[32]) {
    MONITORINFOEXW m = { .cbSize = sizeof m };
    if (!GetMonitorInfoW(MonitorFromWindow(w->hwnd, MONITOR_DEFAULTTONEAREST), (MONITORINFO*)&m)) return false;
    memcpy(device, m.szDevice, sizeof m.szDevice);
    return true;
}
bool bgame_win_on_screen(const RECT* r) { return MonitorFromRect(r, MONITOR_DEFAULTTONULL) != NULL; }

uint32_t bgame_win_post(Window* w, uint32_t id, uint64_t wp, int64_t lp) { return failed(PostMessageW(w->hwnd, id, wp, lp)); }

bool bgame_win_turn(Window* w, uint32_t shown, uint32_t ended) {
    __atomic_store_n(&w->ended, ended, __ATOMIC_RELEASE);
    __atomic_store_n(&w->shown, shown, __ATOMIC_RELEASE);
    return SetEvent(w->turn);
}

bool bgame_win_shape(Window* w, uint32_t shape) { __atomic_store_n(&w->shape, shape, __ATOMIC_RELEASE); return SetEvent(w->turn); }

// The clipboard, from a thread that may wait.
uint32_t bgame_win_board_open(HWND h) { return failed(OpenClipboard(h)); }
bool bgame_win_board_close(void) { return CloseClipboard(); }
uint32_t bgame_win_board_empty(void) { return failed(EmptyClipboard()); }
bool bgame_win_board_has_text(void) { return IsClipboardFormatAvailable(CF_UNICODETEXT); }
HGLOBAL bgame_win_board_text(void) { return GetClipboardData(CF_UNICODETEXT); }
uint32_t bgame_win_board_set(HGLOBAL m) { return failed(SetClipboardData(CF_UNICODETEXT, m) != NULL); }
HGLOBAL bgame_win_memory(size_t bytes) { return GlobalAlloc(GMEM_MOVEABLE, bytes); }
void bgame_win_memory_free(HGLOBAL m) { GlobalFree(m); }
size_t bgame_win_memory_size(HGLOBAL m) { return GlobalSize(m); }
// Both say how many units they copied: none when the memory can't be reached.
size_t bgame_win_memory_write(HGLOBAL m, const wchar_t* from, size_t n) {
    void* to = GlobalLock(m);
    if (!to) return 0;
    memcpy(to, from, n * sizeof *from);
    GlobalUnlock(m);
    return n;
}
size_t bgame_win_memory_read(HGLOBAL m, wchar_t* to, size_t n) {
    const void* from = GlobalLock(m);
    if (!from) return 0;
    memcpy(to, from, n * sizeof *to);
    GlobalUnlock(m);
    return n;
}

uint32_t bgame_win_cursor(POINT* p) { return failed(GetCursorPos(p)); }
uint32_t bgame_win_clip(RECT* r) { return failed(GetClipCursor(r)); }
int32_t bgame_win_metric(int32_t which) { return GetSystemMetrics(which); }

uint32_t bgame_win_pad(uint32_t slot, XINPUT_STATE* s) { return XInputGetState(slot, s); }
unsigned __stdcall bgame_win_pads_thread(void* job); // in pads.blood
HANDLE bgame_win_pads_thread_new(uint64_t job) { return (HANDLE)_beginthreadex(NULL, 0, bgame_win_pads_thread, (void*)job, 0, NULL); }
HANDLE bgame_win_event(void) { return CreateEventW(NULL, TRUE, FALSE, NULL); }
bool bgame_win_event_set(HANDLE event) { return SetEvent(event); }
uint32_t bgame_win_wait(HANDLE handle, uint32_t ms) { return WaitForSingleObject(handle, ms); }
bool bgame_win_handle_close(HANDLE handle) { return CloseHandle(handle); }
uint32_t bgame_win_notice(const wchar_t* title, const wchar_t* text, uint32_t kind) { return failed(MessageBoxW(NULL, text, title, MB_OK | kind)); }
// For tests: the box with this title on the desktop of the thread that asks, its text, and its end.
HWND bgame_win_notice_find(const wchar_t* title) { return FindWindowW(L"#32770", title); }
uint32_t bgame_win_notice_text(HWND box, wchar_t* out, size_t room) { return GetDlgItemTextW(box, 0xFFFF, out, (int)room); }
uint32_t bgame_win_notice_close(HWND box) { return failed(PostMessageW(box, WM_CLOSE, 0, 0)); }
uint32_t bgame_win_terminal(void) { return failed(AttachConsole(ATTACH_PARENT_PROCESS)); }
HANDLE bgame_win_stream(uint32_t which) { return GetStdHandle(which); }
uint32_t bgame_win_stream_kind(HANDLE stream) { return GetFileType(stream); }
uint32_t bgame_win_stream_set(uint32_t which, HANDLE stream) { return failed(SetStdHandle(which, stream)); }
uint32_t bgame_win_program(wchar_t* out, size_t room) { return GetModuleFileNameW(NULL, out, (DWORD)room); }
uint32_t bgame_win_last_error(void) { return GetLastError(); }

// A desktop that nobody sees, where neither the mouse nor the focus ever is. For tests: with one of its own, no thread
// can disturb another or whoever sits here.
HDESK bgame_win_desktop(void) { return GetThreadDesktop(GetCurrentThreadId()); }
HDESK bgame_win_desktop_new(void) {
    wchar_t name[48];
    wsprintfW(name, L"bgame %lu %lu", GetCurrentProcessId(), GetCurrentThreadId());
    return CreateDesktopW(name, NULL, NULL, 0, GENERIC_ALL, NULL);
}
uint32_t bgame_win_desktop_use(HDESK d) { return failed(SetThreadDesktop(d)); }
uint32_t bgame_win_desktop_close(HDESK d) { return failed(CloseDesktop(d)); }

// A window station of its own has a clipboard of its own, too. Also for tests: all programs of this person that ask for
// it get the same, so they take turns with an event that has a name.
HWINSTA bgame_win_station(void) { return GetProcessWindowStation(); }
HWINSTA bgame_win_station_new(void) { return CreateWindowStationW(NULL, 0, GENERIC_ALL, NULL); }
uint32_t bgame_win_station_use(HWINSTA s) { return failed(SetProcessWindowStation(s)); }
bool bgame_win_station_close(HWINSTA s) { return CloseWindowStation(s); }
uint32_t bgame_win_board_open_none(void) { return failed(OpenClipboard(NULL)); } // as another program
HANDLE bgame_win_station_turn(void) { return CreateEventW(NULL, FALSE, TRUE, L"Local\\bgame tests a clipboard"); }

uint32_t bgame_win_last_touch(void) { LASTINPUTINFO i = { .cbSize = sizeof i }; return GetLastInputInfo(&i) ? i.dwTime : 0; }
uint64_t bgame_win_milliseconds(void) { return GetTickCount64(); }

DPI_AWARENESS_CONTEXT bgame_win_dpi_enter(void) { return SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2); }
void bgame_win_dpi_leave(DPI_AWARENESS_CONTEXT before) { SetThreadDpiAwarenessContext(before); }
uint32_t bgame_win_words(uint32_t error, wchar_t* out, size_t room) {
    return FormatMessageW(FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS, NULL, error, 0, out, (DWORD)room, NULL);
}
