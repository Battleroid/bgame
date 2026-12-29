// The speakers and the microphone through libasound. Each function is there for one call; when to make which is
// decided in Blood (src/sound/).
// The declarations are ours, so that a build doesn't need ALSA's headers. With BGAME_SYSTEM_HEADERS the real ones come
// first, and then one that differs is an error (proof/headers.sh).
#include <dlfcn.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>

#ifdef BGAME_SYSTEM_HEADERS
#include <alsa/asoundlib.h>
#else
typedef struct _snd_pcm snd_pcm_t;
typedef long snd_pcm_sframes_t;
typedef unsigned long snd_pcm_uframes_t;
typedef enum { SND_PCM_STREAM_PLAYBACK = 0, SND_PCM_STREAM_CAPTURE = 1 } snd_pcm_stream_t;
typedef enum { SND_PCM_FORMAT_FLOAT_LE = 14 } snd_pcm_format_t;
typedef enum { SND_PCM_ACCESS_RW_INTERLEAVED = 3 } snd_pcm_access_t;
typedef enum { SND_PCM_STATE_OPEN = 0 } snd_pcm_state_t;
typedef void (*snd_lib_error_handler_t)(const char* file, int line, const char* function, int err, const char* fmt, ...);
enum { SND_PCM_NONBLOCK = 1 };
#endif

int snd_pcm_open(snd_pcm_t** pcm, const char* name, snd_pcm_stream_t stream, int mode);
int snd_pcm_close(snd_pcm_t* pcm);
int snd_pcm_set_params(snd_pcm_t* pcm, snd_pcm_format_t format, snd_pcm_access_t access, unsigned int channels, unsigned int rate,
                       int soft_resample, unsigned int latency);
int snd_pcm_get_params(snd_pcm_t* pcm, snd_pcm_uframes_t* buffer, snd_pcm_uframes_t* period);
snd_pcm_state_t snd_pcm_state(snd_pcm_t* pcm);
int snd_pcm_prepare(snd_pcm_t* pcm);
int snd_pcm_drain(snd_pcm_t* pcm);
int snd_pcm_drop(snd_pcm_t* pcm);
int snd_pcm_wait(snd_pcm_t* pcm, int timeout);
int snd_pcm_recover(snd_pcm_t* pcm, int err, int silent);
snd_pcm_sframes_t snd_pcm_avail_update(snd_pcm_t* pcm);
snd_pcm_sframes_t snd_pcm_writei(snd_pcm_t* pcm, const void* buffer, snd_pcm_uframes_t frames);
int snd_pcm_start(snd_pcm_t* pcm);
int snd_pcm_avail_delay(snd_pcm_t* pcm, snd_pcm_sframes_t* avail, snd_pcm_sframes_t* delay);
snd_pcm_sframes_t snd_pcm_readi(snd_pcm_t* pcm, void* buffer, snd_pcm_uframes_t frames);
int snd_device_name_hint(int card, const char* kind, void*** hints);
char* snd_device_name_get_hint(const void* hint, const char* id);
int snd_device_name_free_hint(void** hints);
const char* snd_strerror(int error);
int snd_lib_error_set_handler(snd_lib_error_handler_t handler);

#define ALSA(F) \
  F(snd_pcm_open) F(snd_pcm_close) F(snd_pcm_set_params) F(snd_pcm_get_params) F(snd_pcm_state) F(snd_pcm_prepare) \
  F(snd_pcm_drain) F(snd_pcm_drop) F(snd_pcm_wait) F(snd_pcm_recover) F(snd_pcm_avail_update) F(snd_pcm_writei) \
  F(snd_pcm_start) F(snd_pcm_avail_delay) F(snd_pcm_readi) F(snd_device_name_hint) F(snd_device_name_get_hint) F(snd_device_name_free_hint) \
  F(snd_strerror) F(snd_lib_error_set_handler)
#define FIELD(name) __typeof__(&name) name;
#define FIND(name) && (t.name = (__typeof__(&name))dlsym(lib, #name))
typedef struct { ALSA(FIELD) } Alsa;

// It stays open until the program ends: other code in it may use it, too.
const Alsa* bgame_alsa_load(const char* file) {
  static Alsa kept;
  Alsa t;
  void* lib = dlopen(file, RTLD_NOW | RTLD_LOCAL);
  return lib ALSA(FIND) ? (kept = t, &kept) : NULL;
}

// ALSA writes to stderr by itself for each device it can't open. What it returns says the same.
static void say_nothing(const char* file, int line, const char* function, int err, const char* fmt, ...) {
  (void)file, (void)line, (void)function, (void)err, (void)fmt;
}
void bgame_alsa_quiet(const Alsa* a) { a->snd_lib_error_set_handler(say_nothing); }

snd_pcm_t* bgame_alsa_open(const Alsa* a, const char* device, int32_t* error) {
  snd_pcm_t* pcm = NULL;
  *error = a->snd_pcm_open(&pcm, device, SND_PCM_STREAM_PLAYBACK, SND_PCM_NONBLOCK);
  return pcm;
}
void bgame_alsa_close(const Alsa* a, snd_pcm_t* pcm) { a->snd_pcm_close(pcm); }
int32_t bgame_alsa_set(const Alsa* a, snd_pcm_t* pcm, uint32_t channels, uint32_t rate, uint32_t latency_us) {
  return a->snd_pcm_set_params(pcm, SND_PCM_FORMAT_FLOAT_LE, SND_PCM_ACCESS_RW_INTERLEAVED, channels, rate, 1, latency_us);
}
int32_t bgame_alsa_sizes(const Alsa* a, snd_pcm_t* pcm, uint64_t* buffer, uint64_t* period) {
  return a->snd_pcm_get_params(pcm, buffer, period);
}
int32_t bgame_alsa_state(const Alsa* a, snd_pcm_t* pcm) { return a->snd_pcm_state(pcm); }
int32_t bgame_alsa_prepare(const Alsa* a, snd_pcm_t* pcm) { return a->snd_pcm_prepare(pcm); }
int32_t bgame_alsa_drain(const Alsa* a, snd_pcm_t* pcm) { return a->snd_pcm_drain(pcm); }
int32_t bgame_alsa_drop(const Alsa* a, snd_pcm_t* pcm) { return a->snd_pcm_drop(pcm); }
int32_t bgame_alsa_wait(const Alsa* a, snd_pcm_t* pcm, int32_t timeout_ms) { return a->snd_pcm_wait(pcm, timeout_ms); }
int32_t bgame_alsa_recover(const Alsa* a, snd_pcm_t* pcm, int32_t error) { return a->snd_pcm_recover(pcm, error, 1); }
int64_t bgame_alsa_room(const Alsa* a, snd_pcm_t* pcm) { return a->snd_pcm_avail_update(pcm); }
int64_t bgame_alsa_write(const Alsa* a, snd_pcm_t* pcm, const float* samples, uint64_t frames) {
  return a->snd_pcm_writei(pcm, samples, frames);
}

// --- The microphone
snd_pcm_t* bgame_alsa_listen(const Alsa* a, const char* device, int32_t* error) {
  snd_pcm_t* pcm = NULL;
  *error = a->snd_pcm_open(&pcm, device, SND_PCM_STREAM_CAPTURE, SND_PCM_NONBLOCK);
  return pcm;
}
int32_t bgame_alsa_start(const Alsa* a, snd_pcm_t* pcm) { return a->snd_pcm_start(pcm); }
int32_t bgame_alsa_there(const Alsa* a, snd_pcm_t* pcm, int64_t* ready, int64_t* delay) { return a->snd_pcm_avail_delay(pcm, ready, delay); }
int64_t bgame_alsa_read(const Alsa* a, snd_pcm_t* pcm, float* samples, uint64_t frames) { return a->snd_pcm_readi(pcm, samples, frames); }
// The list ends with a NULL.
void** bgame_alsa_hints(const Alsa* a, int32_t* error) {
  void** hints = NULL;
  *error = a->snd_device_name_hint(-1, "pcm", &hints);
  return hints;
}
const void* bgame_alsa_hint(void* const* hints, uint32_t i) { return hints[i]; }
char* bgame_alsa_hint_text(const Alsa* a, const void* hint, const char* which) { return a->snd_device_name_get_hint(hint, which); }
void bgame_alsa_hint_text_free(char* text) { free(text); }
void bgame_alsa_hints_free(const Alsa* a, void** hints) { a->snd_device_name_free_hint(hints); }

const char* bgame_alsa_words(const Alsa* a, int32_t error) { return a->snd_strerror(error); }
