// A program that listens as a screen reader does, and writes what it hears. It speaks nothing.
//
//     clang -O2 pkg/windows/proof/hear.c -luser32 -lole32 -loleaut32 -o build/hear.exe
//     build/hear.exe TITLE SECONDS [keep | hang]
//
// keep: holds on to every element it gets, and asks each for its name at the end, when the window may be long gone.
// hang: never comes back from the first sentence until its time is over.
#define COBJMACROS
#define UNICODE
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <initguid.h>
#include <uiautomation.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int keep, hang;
static ULONGLONG until;
static IUIAutomationElement* kept[256];
static LONG heard;

static HRESULT STDMETHODCALLTYPE query(IUIAutomationNotificationEventHandler* me, REFIID id, void** out) {
    *out = IsEqualIID(id, &IID_IUnknown) || IsEqualIID(id, &IID_IUIAutomationNotificationEventHandler) ? me : NULL;
    return *out ? S_OK : E_NOINTERFACE;
}
static ULONG STDMETHODCALLTYPE count(IUIAutomationNotificationEventHandler* me) { (void)me; return 1; }
static HRESULT STDMETHODCALLTYPE hear(IUIAutomationNotificationEventHandler* me, IUIAutomationElement* from, enum NotificationKind kind, enum NotificationProcessing how, BSTR text, BSTR about) {
    (void)me;
    LONG n = InterlockedIncrement(&heard) - 1;
    char words[4096] = "";
    WideCharToMultiByte(CP_UTF8, 0, text, -1, words, sizeof words, NULL, NULL);
    printf("heard, kind %d, processing %d, about %ls: %s\n", kind, how, about, words);
    fflush(stdout);
    if (keep && from && n < 256) { IUIAutomationElement_AddRef(from); kept[n] = from; }
    while (hang && GetTickCount64() < until) Sleep(10);
    return S_OK;
}
static IUIAutomationNotificationEventHandlerVtbl table = { query, count, count, hear };
static IUIAutomationNotificationEventHandler handler = { &table };

int main(int n, char** args) {
    if (n < 3) { puts("hear.exe TITLE SECONDS [keep | hang]"); return 64; }
    keep = n > 3 && !strcmp(args[3], "keep");
    hang = n > 3 && !strcmp(args[3], "hang");
    until = GetTickCount64() + (ULONGLONG)atoi(args[2]) * 1000;
    wchar_t title[256];
    MultiByteToWideChar(CP_UTF8, 0, args[1], -1, title, 256);
    IUIAutomation5* u = NULL;
    HRESULT r = CoInitializeEx(NULL, COINIT_MULTITHREADED);
    if (SUCCEEDED(r)) r = CoCreateInstance(&CLSID_CUIAutomation8, NULL, CLSCTX_INPROC_SERVER, &IID_IUIAutomation5, (void**)&u);
    HWND h = NULL;
    while (SUCCEEDED(r) && !(h = FindWindowW(NULL, title)) && GetTickCount64() < until) Sleep(5);
    IUIAutomationElement* window = NULL;
    if (SUCCEEDED(r)) r = IUIAutomation5_ElementFromHandle(u, h, &window);
    if (SUCCEEDED(r)) r = IUIAutomation5_AddNotificationEventHandler(u, window, TreeScope_Subtree, NULL, &handler);
    if (FAILED(r)) { printf("can't listen: %08lx\n", r); return 1; }
    puts("listens");
    fflush(stdout);
    while (GetTickCount64() < until) Sleep(10);
    for (LONG i = 0; i < heard && i < 256; i++) {
        BSTR name = NULL;
        if (kept[i]) { r = IUIAutomationElement_get_CurrentName(kept[i], &name); printf("asked an old one: %08lx %ls\n", r, name ? name : L""); }
    }
    printf("heard %ld\n", heard);
    return 0;
}
