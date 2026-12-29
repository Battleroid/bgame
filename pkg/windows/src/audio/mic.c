// The microphone: one function for one call into Windows. What it means, and what comes next, is in the Blood beside it.
#define WIN32_LEAN_AND_MEAN
#define COBJMACROS
#include <windows.h>
#include <objbase.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <propsys.h>
#include <process.h>
#include <stdint.h>

// No library that comes with Windows holds these.
static const GUID I_CLIENT2 = {0x726778CD, 0xF60A, 0x4EDA, {0x82, 0xDE, 0xE4, 0x76, 0x10, 0xCD, 0x78, 0xAA}};
static const GUID I_CAPTURE = {0xC8ADBD64, 0xE71E, 0x48A0, {0xA4, 0xDE, 0x18, 0x5C, 0x39, 0x5C, 0xD3, 0x17}};
static const GUID I_ECHO = {0xF4AE25B5, 0xAAA3, 0x437D, {0xB6, 0xB3, 0xDB, 0xBE, 0x2D, 0x0E, 0x95, 0x49}};
static const GUID I_EFFECTS = {0x4460B3AE, 0x4B44, 0x4527, {0x86, 0x76, 0x75, 0x48, 0xA8, 0xAC, 0xD2, 0x60}};
static const PROPERTYKEY FRIENDLY_NAME = {{0xA45C254E, 0xDF1C, 0x4EFD, {0x80, 0x20, 0x67, 0xD1, 0x46, 0xA8, 0x50, 0xE0}}, 14};

// --- Which there are. Whatever makes something gives it back, or NULL with the reason in `hr`.

IMMDevice* bgame_wasapi_mic_default(IMMDeviceEnumerator* e, HRESULT* hr) { IMMDevice* d = NULL; *hr = IMMDeviceEnumerator_GetDefaultAudioEndpoint(e, eCapture, eCommunications, &d); return d; }
IMMDeviceCollection* bgame_wasapi_mic_all(IMMDeviceEnumerator* e, HRESULT* hr) { IMMDeviceCollection* c = NULL; *hr = IMMDeviceEnumerator_EnumAudioEndpoints(e, eCapture, DEVICE_STATE_ACTIVE, &c); return c; }
HRESULT bgame_wasapi_mic_count(IMMDeviceCollection* c, uint32_t* n) { return IMMDeviceCollection_GetCount(c, n); }
IMMDevice* bgame_wasapi_mic_item(IMMDeviceCollection* c, uint32_t i, HRESULT* hr) { IMMDevice* d = NULL; *hr = IMMDeviceCollection_Item(c, i, &d); return d; }
IPropertyStore* bgame_wasapi_mic_properties(IMMDevice* d, HRESULT* hr) { IPropertyStore* s = NULL; *hr = IMMDevice_OpenPropertyStore(d, STGM_READ, &s); return s; }
// The text in a PROPVARIANT of this kind is freed like any other.
uint16_t* bgame_wasapi_mic_name(IPropertyStore* s, HRESULT* hr) { PROPVARIANT v = {0}; *hr = IPropertyStore_GetValue(s, &FRIENDLY_NAME, &v); return (uint16_t*)v.pwszVal; }
void bgame_wasapi_text(const uint16_t* text, uint16_t* out, size_t room) { lstrcpynW((LPWSTR)out, (LPCWSTR)text, (int)room); }

// --- A stream from one

void* bgame_wasapi_client2(IAudioClient* c, HRESULT* hr) { void* p = NULL; *hr = IAudioClient_QueryInterface(c, &I_CLIENT2, &p); return p; }
HRESULT bgame_wasapi_client_category(IAudioClient2* c, uint32_t category) {
    const AudioClientProperties p = {.cbSize = sizeof p, .eCategory = (AUDIO_STREAM_CATEGORY)category};
    return IAudioClient2_SetClientProperties(c, &p);
}
void* bgame_wasapi_capture_new(IAudioClient* c, HRESULT* hr) { void* p = NULL; *hr = IAudioClient_GetService(c, &I_CAPTURE, &p); return p; }
HRESULT bgame_wasapi_capture_next(IAudioCaptureClient* c, uint32_t* frames) { return IAudioCaptureClient_GetNextPacketSize(c, frames); }
BYTE* bgame_wasapi_capture_take(IAudioCaptureClient* c, uint32_t* frames, uint32_t* flags, uint64_t* at, HRESULT* hr) { BYTE* p = NULL; *hr = IAudioCaptureClient_GetBuffer(c, &p, frames, (DWORD*)flags, NULL, at); return p; }
void bgame_wasapi_capture_read(const BYTE* from, uint32_t first, float* to, size_t count) { memcpy(to, (const float*)from + first, count * sizeof(float)); }
HRESULT bgame_wasapi_capture_give(IAudioCaptureClient* c, uint32_t frames) { return IAudioCaptureClient_ReleaseBuffer(c, frames); }

unsigned __stdcall bgame_wasapi_mic_thread(void* job); // in mic_endpoint.blood
HANDLE bgame_wasapi_mic_thread_new(uint64_t job) { return (HANDLE)_beginthreadex(NULL, 0, bgame_wasapi_mic_thread, (void*)job, 0, NULL); }

// --- What Windows does to the sound

void* bgame_wasapi_echo_new(IAudioClient* c, HRESULT* hr) { void* p = NULL; *hr = IAudioClient_GetService(c, &I_ECHO, &p); return p; }
HRESULT bgame_wasapi_echo_of(IAcousticEchoCancellationControl* e, const uint16_t* id) { return IAcousticEchoCancellationControl_SetEchoCancellationRenderEndpoint(e, (LPCWSTR)id); }
HRESULT bgame_wasapi_echo_of_any(IAcousticEchoCancellationControl* e) { return IAcousticEchoCancellationControl_SetEchoCancellationRenderEndpoint(e, NULL); }
void* bgame_wasapi_effects_new(IAudioClient* c, HRESULT* hr) { void* p = NULL; *hr = IAudioClient_GetService(c, &I_EFFECTS, &p); return p; }
AUDIO_EFFECT* bgame_wasapi_effects_all(IAudioEffectsManager* m, uint32_t* count, HRESULT* hr) { AUDIO_EFFECT* all = NULL; *hr = IAudioEffectsManager_GetAudioEffects(m, &all, count); return all; }
void bgame_wasapi_effects_free(AUDIO_EFFECT* all) { CoTaskMemFree(all); }
// Six words: the four of its GUID, whether its state may be set, and whether it is on.
void bgame_wasapi_effects_at(const AUDIO_EFFECT* all, uint32_t i, uint32_t* out) { memcpy(out, all + i, sizeof *all); }
HRESULT bgame_wasapi_effects_set(IAudioEffectsManager* m, const uint32_t* id, int32_t on) { return IAudioEffectsManager_SetAudioEffectState(m, *(const GUID*)id, (AUDIO_EFFECT_STATE)on); }
_Static_assert(sizeof(AUDIO_EFFECT) == 24, "six words");

// Hears that the effects changed. As with the devices' listener, nobody has to count: Windows takes one reference when it is
// registered, gives it back before unregistering is done, and never asks for another interface (tried on Windows 11 26100).
typedef struct { const IAudioEffectsChangedNotificationClientVtbl* table; HANDLE changed; } Noticer;
static HRESULT STDMETHODCALLTYPE ask(IAudioEffectsChangedNotificationClient* me, REFIID id, void** out) { return *out = NULL, E_NOINTERFACE; }
static ULONG STDMETHODCALLTYPE count(IAudioEffectsChangedNotificationClient* me) { return 1; }
static HRESULT STDMETHODCALLTYPE on_change(IAudioEffectsChangedNotificationClient* me) { return SetEvent(((Noticer*)me)->changed) ? S_OK : E_FAIL; }
static const IAudioEffectsChangedNotificationClientVtbl NOTICER = {ask, count, count, on_change};
Noticer* bgame_wasapi_noticer_new(void) { return CoTaskMemAlloc(sizeof(Noticer)); }
void bgame_wasapi_noticer_set(Noticer* n, HANDLE changed) { *n = (Noticer){&NOTICER, changed}; }
void bgame_wasapi_noticer_free(Noticer* n) { CoTaskMemFree(n); }
HRESULT bgame_wasapi_notice(IAudioEffectsManager* m, Noticer* n) { return IAudioEffectsManager_RegisterAudioEffectsChangedNotificationCallback(m, (IAudioEffectsChangedNotificationClient*)n); }
HRESULT bgame_wasapi_unnotice(IAudioEffectsManager* m, Noticer* n) { return IAudioEffectsManager_UnregisterAudioEffectsChangedNotificationCallback(m, (IAudioEffectsChangedNotificationClient*)n); }
