// What a device is given to play, recorded before it gets there. One function for one call into Windows.
#define WIN32_LEAN_AND_MEAN
#define COBJMACROS
#include <windows.h>
#include <objbase.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <propsys.h>
#include <stdint.h>

static const GUID ENUMERATOR = {0xBCDE0395, 0xE52F, 0x467C, {0x8E, 0x3D, 0xC4, 0x57, 0x92, 0x91, 0x69, 0x2E}};
static const GUID I_ENUMERATOR = {0xA95664D2, 0x9614, 0x4F35, {0xA7, 0x46, 0xDE, 0x8D, 0xB6, 0x36, 0x17, 0xE6}};
static const GUID I_CLIENT = {0x1CB9AD4C, 0xDBFA, 0x4C32, {0xB1, 0x78, 0xC2, 0xF5, 0x68, 0xA7, 0x03, 0xB2}};
static const GUID I_CAPTURE = {0xC8ADBD64, 0xE71E, 0x48A0, {0xA4, 0xDE, 0x18, 0x5C, 0x39, 0x5C, 0xD3, 0x17}};
static const GUID FLOAT_SAMPLES = {0x00000003, 0x0000, 0x0010, {0x80, 0x00, 0x00, 0xAA, 0x00, 0x38, 0x9B, 0x71}};
static const PROPERTYKEY FRIENDLY_NAME = {{0xA45C254E, 0xDF1C, 0x4EFD, {0x80, 0x20, 0x67, 0xD1, 0x46, 0xA8, 0x50, 0xE0}}, 14};

HRESULT bgame_wasapi_loop_enter(void) { return CoInitializeEx(NULL, COINIT_MULTITHREADED); }
void bgame_wasapi_loop_leave(void) { CoUninitialize(); }
void bgame_wasapi_loop_release(IUnknown* object) { IUnknown_Release(object); }

void* bgame_wasapi_loop_enumerator(HRESULT* hr) { void* p = NULL; *hr = CoCreateInstance(&ENUMERATOR, NULL, CLSCTX_ALL, &I_ENUMERATOR, &p); return p; }
IMMDeviceCollection* bgame_wasapi_loop_all(IMMDeviceEnumerator* e, HRESULT* hr) { IMMDeviceCollection* c = NULL; *hr = IMMDeviceEnumerator_EnumAudioEndpoints(e, eRender, DEVICE_STATE_ACTIVE, &c); return c; }
HRESULT bgame_wasapi_loop_count(IMMDeviceCollection* c, uint32_t* n) { return IMMDeviceCollection_GetCount(c, n); }
IMMDevice* bgame_wasapi_loop_item(IMMDeviceCollection* c, uint32_t i, HRESULT* hr) { IMMDevice* d = NULL; *hr = IMMDeviceCollection_Item(c, i, &d); return d; }
IMMDevice* bgame_wasapi_loop_default(IMMDeviceEnumerator* e, HRESULT* hr) { IMMDevice* d = NULL; *hr = IMMDeviceEnumerator_GetDefaultAudioEndpoint(e, eRender, eConsole, &d); return d; }
IMMDevice* bgame_wasapi_loop_named(IMMDeviceEnumerator* e, const uint16_t* id, HRESULT* hr) { IMMDevice* d = NULL; *hr = IMMDeviceEnumerator_GetDevice(e, (LPCWSTR)id, &d); return d; }
uint16_t* bgame_wasapi_loop_id(IMMDevice* d, HRESULT* hr) { LPWSTR id = NULL; *hr = IMMDevice_GetId(d, &id); return (uint16_t*)id; }
IPropertyStore* bgame_wasapi_loop_properties(IMMDevice* d, HRESULT* hr) { IPropertyStore* s = NULL; *hr = IMMDevice_OpenPropertyStore(d, STGM_READ, &s); return s; }
// The text in a PROPVARIANT of this kind is freed like any other.
uint16_t* bgame_wasapi_loop_name(IPropertyStore* s, HRESULT* hr) { PROPVARIANT v = {0}; *hr = IPropertyStore_GetValue(s, &FRIENDLY_NAME, &v); return (uint16_t*)v.pwszVal; }
void bgame_wasapi_loop_text(const uint16_t* text, uint16_t* out, size_t room) { lstrcpynW((LPWSTR)out, (LPCWSTR)text, (int)room); }
void bgame_wasapi_loop_text_free(uint16_t* text) { CoTaskMemFree(text); }

void* bgame_wasapi_loop_client(IMMDevice* d, HRESULT* hr) { void* p = NULL; *hr = IMMDevice_Activate(d, &I_CLIENT, CLSCTX_ALL, NULL, &p); return p; }
// Stereo at the rate that the caller knows the device to have, so that nothing is converted on this side.
HRESULT bgame_wasapi_loop_init(IAudioClient* c, uint32_t rate) {
    const WAVEFORMATEXTENSIBLE f = {
        .Format = {.wFormatTag = WAVE_FORMAT_EXTENSIBLE, .nChannels = 2, .nSamplesPerSec = rate, .nAvgBytesPerSec = rate * 8,
                   .nBlockAlign = 8, .wBitsPerSample = 32, .cbSize = sizeof f - sizeof f.Format},
        .Samples.wValidBitsPerSample = 32, .dwChannelMask = 3, .SubFormat = FLOAT_SAMPLES};
    return IAudioClient_Initialize(c, AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, 5000000, 0, &f.Format, NULL);
}
void* bgame_wasapi_loop_capture(IAudioClient* c, HRESULT* hr) { void* p = NULL; *hr = IAudioClient_GetService(c, &I_CAPTURE, &p); return p; }
HRESULT bgame_wasapi_loop_start(IAudioClient* c) { return IAudioClient_Start(c); }
HRESULT bgame_wasapi_loop_waiting(IAudioCaptureClient* c, uint32_t* frames) { return IAudioCaptureClient_GetNextPacketSize(c, frames); }
BYTE* bgame_wasapi_loop_take(IAudioCaptureClient* c, uint32_t* frames, uint32_t* flags, uint64_t* at, HRESULT* hr) { BYTE* p = NULL; *hr = IAudioCaptureClient_GetBuffer(c, &p, frames, (DWORD*)flags, NULL, at); return p; }
void bgame_wasapi_loop_read(const BYTE* from, float* to, size_t count) { memcpy(to, from, count * sizeof(float)); }
HRESULT bgame_wasapi_loop_give(IAudioCaptureClient* c, uint32_t frames) { return IAudioCaptureClient_ReleaseBuffer(c, frames); }
