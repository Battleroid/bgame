// What only C can do for a window: its procedure, and the thread that Windows wants for it. The procedure puts
// messages into a ring that Blood empties (`desk.blood`) and answers those that can't wait for that. Below it, one
// short function for each call.
#define UNICODE
#define WIN32_LEAN_AND_MEAN
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <xinput.h>
#include <stdint.h>
#include <stdlib.h>

// The messages of our own: `desk.blood` has them too.
enum { ROOM = 8192, HOLD = WM_APP, LET_GO, MEND, COVER, PROBE, END, NO_FOCUS = -1 };

typedef struct { uint32_t id, time; uint64_t w; int64_t l; } Message;

typedef struct {
    // Written by the window's thread before `ready`, and never again.
    HWND hwnd;
    HANDLE thread, ready;
    HDESK desktop;
    DWORD error, style;
    const wchar_t* title;
    // The window's thread alone: which capture holds the cursor, or 0. A number, so that a late message about an
    // earlier one can't end it.
    uint32_t held;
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

static void let_go(Window* w) { w->held = 0; ClipCursor(NULL); }

// One pixel in the middle: from there no edge, corner or other window is in reach. The clip alone moves the cursor
// only when the mouse moves next.
static BOOL hold(HWND h) {
    RECT r;
    if (!GetClientRect(h, &r)) return FALSE;
    POINT p = { r.right / 2, r.bottom / 2 };
    return ClientToScreen(h, &p) && ClipCursor(&(RECT){ p.x, p.y, p.x + 1, p.y + 1 }) && SetCursorPos(p.x, p.y);
}

static LRESULT CALLBACK proc(HWND h, UINT id, WPARAM wp, LPARAM lp) {
    if (id == WM_NCCREATE) SetWindowLongPtrW(h, GWLP_USERDATA, (LONG_PTR)((CREATESTRUCTW*)lp)->lpCreateParams);
    Window* w = (Window*)GetWindowLongPtrW(h, GWLP_USERDATA);
    if (!w) return DefWindowProcW(h, id, wp, lp);
    switch (id) {
    case WM_SIZE: case WM_MOVE: case WM_DISPLAYCHANGE: case WM_SETFOCUS: case WM_MOUSEACTIVATE:
    case WM_KEYDOWN: case WM_KEYUP: case WM_SYSKEYDOWN: case WM_SYSKEYUP: case WM_CHAR:
        push(w, id, wp, lp);
        break;
    // The second button that goes down moves the capture from this window to itself.
    case WM_CAPTURECHANGED:
        if ((HWND)lp != h) push(w, id, wp, lp);
        return 0;
    case WM_MOUSEMOVE: case WM_MOUSEWHEEL: case WM_MOUSEHWHEEL: case WM_CLOSE:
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
        if (w->held) let_go(w);
        push(w, id, wp, lp);
        break;
    case WM_SETCURSOR:
        if (!w->held || LOWORD(lp) != HTCLIENT) break;
        SetCursor(NULL);
        return TRUE;
    case WM_INPUT: {
        RAWINPUT raw;
        UINT size = sizeof raw;
        if (GetRawInputData((HRAWINPUT)lp, RID_INPUT, &raw, &size, sizeof raw.header) != (UINT)-1 && raw.header.dwType == RIM_TYPEMOUSE)
            push(w, id, raw.data.mouse.usFlags, (int64_t)(((uint64_t)(uint32_t)raw.data.mouse.lLastY << 32) | (uint32_t)raw.data.mouse.lLastX));
        break;
    }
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
        if (!hold(h)) { DWORD error = GetLastError(); ClipCursor(NULL); return error ? error : ERROR_GEN_FAILURE; }
        w->held = (uint32_t)wp;
        SetCursor(NULL);
        return 0;
    case LET_GO:
        if (!w->held || w->held != wp) return FALSE;
        let_go(w);
        SetCursor(LoadCursorW(NULL, IDC_ARROW));
        return TRUE;
    case MEND:
        if (w->held && w->held == wp) hold(h);
        return 0;
    // Asks for the frame here, because it may be back since this was posted.
    case COVER: {
        MONITORINFO m = { .cbSize = sizeof m };
        if (!(GetWindowLongPtrW(h, GWL_STYLE) & WS_POPUP)) return 0;
        return GetMonitorInfoW(MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST), &m)
            && SetWindowPos(h, NULL, m.rcMonitor.left, m.rcMonitor.top, m.rcMonitor.right - m.rcMonitor.left, m.rcMonitor.bottom - m.rcMonitor.top,
                            SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED) ? 0 : GetLastError();
    }
    // Asking for a pad that isn't there takes long, so it is done here.
    case PROBE: {
        XINPUT_STATE s;
        push(w, id, wp, XInputGetState((DWORD)wp, &s));
        return 0;
    }
    case END: DestroyWindow(h); return 0;
    case WM_DESTROY:
        if (w->held) let_go(w);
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

static uint32_t failed(BOOL ok) { return ok ? 0 : GetLastError(); }

uint32_t bgame_win_register(void) {
    return failed(RegisterClassExW(&(WNDCLASSEXW){
        .cbSize = sizeof(WNDCLASSEXW), .lpfnWndProc = proc, .hInstance = GetModuleHandleW(NULL), .lpszClassName = L"bgame",
        .hCursor = LoadCursorW(NULL, IDC_ARROW), .hIcon = LoadIconW(NULL, IDI_APPLICATION), .hbrBackground = GetStockObject(BLACK_BRUSH) }) != 0);
}

void bgame_win_finish(Window* w) {
    if (w->hwnd) SendMessageW(w->hwnd, END, 0, 0);
    if (w->thread) { WaitForSingleObject(w->thread, INFINITE); CloseHandle(w->thread); }
    if (w->ready) CloseHandle(w->ready);
    _aligned_free(w);
}

// Comes back when the window is there, hidden, or with NULL and why.
Window* bgame_win_start(const wchar_t* title, uint32_t style, uint32_t* error) {
    Window* w = _aligned_malloc(sizeof *w, _Alignof(Window));
    if (!w) { *error = ERROR_OUTOFMEMORY; return NULL; }
    *w = (Window){ .title = title, .style = style, .desktop = GetThreadDesktop(GetCurrentThreadId()) };
    if ((w->ready = CreateEventW(NULL, FALSE, FALSE, NULL)) && (w->thread = CreateThread(NULL, 0, run, w, 0, NULL))) WaitForSingleObject(w->ready, INFINITE);
    else w->error = GetLastError();
    if (w->hwnd) return w;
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
bool bgame_win_focused(Window* w) { return GetForegroundWindow() == w->hwnd; }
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
uint32_t bgame_win_post(Window* w, uint32_t id, uint64_t wp, int64_t lp) { return failed(PostMessageW(w->hwnd, id, wp, lp)); }

uint32_t bgame_win_raw_mouse(Window* w, bool on) {
    return failed(RegisterRawInputDevices(&(RAWINPUTDEVICE){ 1, 2, on ? 0 : RIDEV_REMOVE, on ? w->hwnd : NULL }, 1, sizeof(RAWINPUTDEVICE)));
}
uint32_t bgame_win_cursor(POINT* p) { return failed(GetCursorPos(p)); }
uint32_t bgame_win_set_cursor(const POINT* p) { return failed(SetCursorPos(p->x, p->y)); }
uint32_t bgame_win_clip(RECT* r) { return failed(GetClipCursor(r)); }
int32_t bgame_win_metric(int32_t which) { return GetSystemMetrics(which); }
bool bgame_win_is_down(uint32_t key) { return GetAsyncKeyState((int)key) < 0; }
uint32_t bgame_win_scan_of(uint32_t key) { return MapVirtualKeyW(key, MAPVK_VK_TO_VSC_EX); }
uint32_t bgame_win_pad(uint32_t slot, XINPUT_STATE* s) { return XInputGetState(slot, s); }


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

uint32_t bgame_win_last_touch(void) { LASTINPUTINFO i = { .cbSize = sizeof i }; return GetLastInputInfo(&i) ? i.dwTime : 0; }
uint64_t bgame_win_milliseconds(void) { return GetTickCount64(); }

DPI_AWARENESS_CONTEXT bgame_win_dpi_enter(void) { return SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2); }
void bgame_win_dpi_leave(DPI_AWARENESS_CONTEXT before) { SetThreadDpiAwarenessContext(before); }
uint32_t bgame_win_words(uint32_t error, wchar_t* out, size_t room) {
    return FormatMessageW(FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS, NULL, error, 0, out, (DWORD)room, NULL);
}
