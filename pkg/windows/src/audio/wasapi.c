// One function for one call into Windows. What it means, and what comes next, is in the Blood beside it.
#define WIN32_LEAN_AND_MEAN
#define COBJMACROS
#include <windows.h>
#include <objbase.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <audiopolicy.h>
#include <process.h>
#include <stdint.h>

// No library that comes with Windows holds these.
static const GUID ENUMERATOR = {0xBCDE0395, 0xE52F, 0x467C, {0x8E, 0x3D, 0xC4, 0x57, 0x92, 0x91, 0x69, 0x2E}};
static const GUID I_ENUMERATOR = {0xA95664D2, 0x9614, 0x4F35, {0xA7, 0x46, 0xDE, 0x8D, 0xB6, 0x36, 0x17, 0xE6}};
static const GUID I_CLIENT = {0x1CB9AD4C, 0xDBFA, 0x4C32, {0xB1, 0x78, 0xC2, 0xF5, 0x68, 0xA7, 0x03, 0xB2}};
static const GUID I_RENDER = {0xF294ACFC, 0x3146, 0x4483, {0xA7, 0xBF, 0xAD, 0xDC, 0xA7, 0xC2, 0x60, 0xE2}};
static const GUID I_CLOCK = {0xCD63314F, 0x3FBA, 0x4A1B, {0x81, 0x2C, 0xEF, 0x96, 0x35, 0x87, 0x28, 0xE7}};
static const GUID I_SESSION = {0xF4B1A599, 0x7266, 0x4319, {0xA8, 0xCA, 0xE7, 0x0A, 0xCB, 0x11, 0xE8, 0xCD}};
static const GUID I_SESSION2 = {0xBFB7FF88, 0x7239, 0x4FC9, {0x8F, 0xA2, 0x07, 0xC9, 0x50, 0xBE, 0x9C, 0x6D}};
static const GUID FLOAT_SAMPLES = {0x00000003, 0x0000, 0x0010, {0x80, 0x00, 0x00, 0xAA, 0x00, 0x38, 0x9B, 0x71}};

// --- Threads and events

HANDLE bgame_wasapi_event_new(void) { return CreateEventW(NULL, FALSE, FALSE, NULL); }
int32_t bgame_wasapi_event_set(HANDLE event) { return SetEvent(event); }
int32_t bgame_wasapi_handle_close(HANDLE handle) { return CloseHandle(handle); }
uint32_t bgame_wasapi_wait_one(HANDLE a, uint32_t ms) { return WaitForSingleObject(a, ms); }
uint32_t bgame_wasapi_wait_three(HANDLE a, HANDLE b, HANDLE c, uint32_t ms) { return WaitForMultipleObjects(3, (HANDLE[]){a, b, c}, FALSE, ms); }
uint32_t bgame_wasapi_last_error(void) { return GetLastError(); }

unsigned __stdcall bgame_wasapi_thread(void* job); // in endpoint.blood
HANDLE bgame_wasapi_thread_new(uint64_t job) { return (HANDLE)_beginthreadex(NULL, 0, bgame_wasapi_thread, (void*)job, 0, NULL); }

HRESULT bgame_wasapi_com_enter(void) { return CoInitializeEx(NULL, COINIT_MULTITHREADED | COINIT_DISABLE_OLE1DDE); }
void bgame_wasapi_com_leave(void) { CoUninitialize(); }
void bgame_wasapi_release(IUnknown* object) { IUnknown_Release(object); }

// --- Hearing that a device came, went or became the default one

typedef struct { const IMMNotificationClientVtbl* table; HANDLE changed; } Listener;

// It lives from before it is registered until after it isn't, so nobody has to count. Windows keeps the pointer it was
// given and never asks it for another interface.
static HRESULT STDMETHODCALLTYPE ask(IMMNotificationClient* me, REFIID id, void** out) { return *out = NULL, E_NOINTERFACE; }
static ULONG STDMETHODCALLTYPE count(IMMNotificationClient* me) { return 1; }
static HRESULT ring(IMMNotificationClient* me) { return SetEvent(((Listener*)me)->changed) ? S_OK : E_FAIL; }
static HRESULT STDMETHODCALLTYPE on_state(IMMNotificationClient* me, LPCWSTR id, DWORD state) { return ring(me); }
static HRESULT STDMETHODCALLTYPE on_device(IMMNotificationClient* me, LPCWSTR id) { return ring(me); }
static HRESULT STDMETHODCALLTYPE on_default(IMMNotificationClient* me, EDataFlow flow, ERole role, LPCWSTR id) { return ring(me); }
static HRESULT STDMETHODCALLTYPE on_property(IMMNotificationClient* me, LPCWSTR id, const PROPERTYKEY key) { return S_OK; }
static const IMMNotificationClientVtbl LISTENER = {ask, count, count, on_state, on_device, on_device, on_default, on_property};

Listener* bgame_wasapi_listener_new(void) { return CoTaskMemAlloc(sizeof(Listener)); }
void bgame_wasapi_listener_set(Listener* l, HANDLE changed) { *l = (Listener){&LISTENER, changed}; }
void bgame_wasapi_listener_free(Listener* l) { CoTaskMemFree(l); }
HRESULT bgame_wasapi_listen(IMMDeviceEnumerator* e, Listener* l) { return IMMDeviceEnumerator_RegisterEndpointNotificationCallback(e, (IMMNotificationClient*)l); }
HRESULT bgame_wasapi_unlisten(IMMDeviceEnumerator* e, Listener* l) { return IMMDeviceEnumerator_UnregisterEndpointNotificationCallback(e, (IMMNotificationClient*)l); }

// --- Devices. Whatever makes something gives it back, or NULL with the reason in `hr`.

void* bgame_wasapi_enumerator_new(HRESULT* hr) { void* p = NULL; *hr = CoCreateInstance(&ENUMERATOR, NULL, CLSCTX_ALL, &I_ENUMERATOR, &p); return p; }
IMMDevice* bgame_wasapi_device_default(IMMDeviceEnumerator* e, HRESULT* hr) { IMMDevice* d = NULL; *hr = IMMDeviceEnumerator_GetDefaultAudioEndpoint(e, eRender, eConsole, &d); return d; }
IMMDevice* bgame_wasapi_device_named(IMMDeviceEnumerator* e, const uint16_t* id, HRESULT* hr) { IMMDevice* d = NULL; *hr = IMMDeviceEnumerator_GetDevice(e, (LPCWSTR)id, &d); return d; }
uint16_t* bgame_wasapi_device_id(IMMDevice* d, HRESULT* hr) { LPWSTR id = NULL; *hr = IMMDevice_GetId(d, &id); return (uint16_t*)id; }
int32_t bgame_wasapi_id_compare(const uint16_t* a, const uint16_t* b) { return wcscmp((LPCWSTR)a, (LPCWSTR)b); }
void bgame_wasapi_id_free(uint16_t* id) { CoTaskMemFree(id); }
void* bgame_wasapi_client_new(IMMDevice* d, HRESULT* hr) { void* p = NULL; *hr = IMMDevice_Activate(d, &I_CLIENT, CLSCTX_ALL, NULL, &p); return p; }

// --- A stream on a device

HRESULT bgame_wasapi_client_init(IAudioClient* c, uint32_t rate, uint32_t channels, uint32_t speakers) {
    const WAVEFORMATEXTENSIBLE f = {
        .Format = {.wFormatTag = WAVE_FORMAT_EXTENSIBLE, .nChannels = (WORD)channels, .nSamplesPerSec = rate, .nAvgBytesPerSec = rate * channels * 4,
                   .nBlockAlign = (WORD)(channels * 4), .wBitsPerSample = 32, .cbSize = sizeof f - sizeof f.Format},
        .Samples.wValidBitsPerSample = 32, .dwChannelMask = speakers, .SubFormat = FLOAT_SAMPLES};
    return IAudioClient_Initialize(c, AUDCLNT_SHAREMODE_SHARED,
        AUDCLNT_STREAMFLAGS_EVENTCALLBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY, 0, 0, &f.Format, NULL);
}
HRESULT bgame_wasapi_client_event(IAudioClient* c, HANDLE ready) { return IAudioClient_SetEventHandle(c, ready); }
HRESULT bgame_wasapi_client_size(IAudioClient* c, uint32_t* frames) { return IAudioClient_GetBufferSize(c, frames); }
HRESULT bgame_wasapi_client_waiting(IAudioClient* c, uint32_t* frames) { return IAudioClient_GetCurrentPadding(c, frames); }
HRESULT bgame_wasapi_client_start(IAudioClient* c) { return IAudioClient_Start(c); }
HRESULT bgame_wasapi_client_stop(IAudioClient* c) { return IAudioClient_Stop(c); }

void* bgame_wasapi_render_new(IAudioClient* c, HRESULT* hr) { void* p = NULL; *hr = IAudioClient_GetService(c, &I_RENDER, &p); return p; }
BYTE* bgame_wasapi_render_take(IAudioRenderClient* r, uint32_t frames, HRESULT* hr) { BYTE* p = NULL; *hr = IAudioRenderClient_GetBuffer(r, frames, &p); return p; }
void bgame_wasapi_render_fill(BYTE* to, const float* from, size_t count) { memcpy(to, from, count * sizeof(float)); }
HRESULT bgame_wasapi_render_give(IAudioRenderClient* r, uint32_t frames) { return IAudioRenderClient_ReleaseBuffer(r, frames, 0); }

void* bgame_wasapi_clock_new(IAudioClient* c, HRESULT* hr) { void* p = NULL; *hr = IAudioClient_GetService(c, &I_CLOCK, &p); return p; }
HRESULT bgame_wasapi_clock_rate(IAudioClock* c, uint64_t* rate) { return IAudioClock_GetFrequency(c, rate); }
HRESULT bgame_wasapi_clock_at(IAudioClock* c, uint64_t* at) { return IAudioClock_GetPosition(c, at, NULL); }

// Windows turns other sound down while somebody listens to a microphone for a call. This says whether ours is left alone.
void* bgame_wasapi_session_new(IAudioClient* c, HRESULT* hr) { void* p = NULL; *hr = IAudioClient_GetService(c, &I_SESSION, &p); return p; }
void* bgame_wasapi_session2(IAudioSessionControl* s, HRESULT* hr) { void* p = NULL; *hr = IAudioSessionControl_QueryInterface(s, &I_SESSION2, &p); return p; }
HRESULT bgame_wasapi_session_own_level(IAudioSessionControl2* s, int32_t on) { return IAudioSessionControl2_SetDuckingPreference(s, on); }
