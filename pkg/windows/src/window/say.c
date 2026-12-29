// One sentence for a screen reader. Windows wants an object for that: the event of a provider that isn't our own, such as
// the one UiaHostProviderFromHwnd has for a window, answers S_OK and nobody hears it.
#define COBJMACROS
#define UNICODE
#define WIN32_LEAN_AND_MEAN
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <initguid.h>
#include <ole2.h>
#include <uiautomation.h>
#include <stdint.h>

// The window it speaks for, or none. Programs that listen may keep the object for as long as they like, and ask it from any
// thread. So it is never freed, knows nothing else, and answers the same after the window is gone.
static HWND speaker;

static HRESULT STDMETHODCALLTYPE query(IRawElementProviderSimple* me, REFIID id, void** out) {
    if (!out) return E_POINTER;
    BOOL known = IsEqualIID(id, &IID_IUnknown) || IsEqualIID(id, &IID_IRawElementProviderSimple);
    *out = known ? me : NULL;
    return known ? S_OK : E_NOINTERFACE;
}
static ULONG STDMETHODCALLTYPE count(IRawElementProviderSimple* me) { (void)me; return 1; }
static HRESULT STDMETHODCALLTYPE options(IRawElementProviderSimple* me, enum ProviderOptions* out) { (void)me; *out = ProviderOptions_ServerSideProvider; return S_OK; }
static HRESULT STDMETHODCALLTYPE pattern(IRawElementProviderSimple* me, PATTERNID id, IUnknown** out) { (void)me; (void)id; *out = NULL; return S_OK; }
static HRESULT STDMETHODCALLTYPE property(IRawElementProviderSimple* me, PROPERTYID id, VARIANT* out) { (void)me; (void)id; out->vt = VT_EMPTY; return S_OK; }
static HRESULT STDMETHODCALLTYPE host(IRawElementProviderSimple* me, IRawElementProviderSimple** out) {
    (void)me;
    *out = NULL;
    return UiaHostProviderFromHwnd(__atomic_load_n(&speaker, __ATOMIC_ACQUIRE), out);
}
static IRawElementProviderSimpleVtbl table = { query, count, count, options, pattern, property, host };
static IRawElementProviderSimple provider = { &table };

bool bgame_win_say_heard(void) { return UiaClientsAreListening(); }
// Each of these waits for the programs that listen.
int32_t bgame_win_say(HWND h, const wchar_t* text) {
    __atomic_store_n(&speaker, h, __ATOMIC_RELEASE);
    BSTR words = SysAllocString(text), about = SysAllocString(L"bgame");
    HRESULT r = words && about ? UiaRaiseNotificationEvent(&provider, NotificationKind_Other, NotificationProcessing_MostRecent, words, about) : E_OUTOFMEMORY;
    SysFreeString(words);
    SysFreeString(about);
    return r;
}
int32_t bgame_win_say_end(void) { return UiaDisconnectProvider(&provider); }
void bgame_win_say_nobody(void) { __atomic_store_n(&speaker, NULL, __ATOMIC_RELEASE); }
