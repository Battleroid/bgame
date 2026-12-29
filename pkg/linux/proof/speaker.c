// A sound card for the tests, where there is none: a plugin that ALSA itself loads. It plays in real time and appends what
// was heard to $BGAME_SPEAKER/heard. While $BGAME_SPEAKER/gone exists the card is unplugged. "bgame" takes what bgame
// writes as it is, "bgame_cd" only 16 bits at 44.1 kHz, so that ALSA has to convert. Its microphone hears no room: each
// sample is its own number since the card was opened, of 16384, in units of 2^-15, as ALSA mixes channels in 16 bits. While $BGAME_SPEAKER/forbidden exists nobody may
// open that, and while $BGAME_SPEAKER/deaf does it doesn't answer whoever tries.
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/timerfd.h>
#include <time.h>
#include <unistd.h>

// From alsa/pcm_ioplug.h, version 1.0.2.
typedef unsigned long Frames;
typedef struct { void* addr; unsigned first, step; } Area;
typedef struct Plug Plug;
typedef struct {
  int (*start)(Plug*);
  int (*stop)(Plug*);
  long (*pointer)(Plug*);
  long (*transfer)(Plug*, const Area*, Frames offset, Frames size);
  int (*close)(Plug*);
  int (*hw_params)(Plug*, void*);
  int (*hw_free)(Plug*);
  int (*sw_params)(Plug*, void*);
  int (*prepare)(Plug*);
  int (*drain)(Plug*);
  int (*pause)(Plug*, int);
  int (*resume)(Plug*);
  int (*poll_descriptors_count)(Plug*);
  int (*poll_descriptors)(Plug*, struct pollfd*, unsigned);
  int (*poll_revents)(Plug*, struct pollfd*, unsigned, unsigned short*);
  void* others[8];
} Calls;
struct Plug {
  unsigned version;
  const char* name;
  unsigned flags;
  int poll_fd;
  unsigned poll_events;
  unsigned mmap_rw;
  const Calls* callback;
  void* private_data;
  void* pcm;
  int stream, state;
  volatile Frames appl_ptr, hw_ptr;
  int nonblock, access, format;
  unsigned channels, rate;
  Frames period_size, buffer_size;
};
int snd_pcm_ioplug_create(Plug*, const char* name, int stream, int mode);
int snd_pcm_ioplug_set_param_list(Plug*, int type, unsigned count, const unsigned* list);
int snd_pcm_ioplug_set_param_minmax(Plug*, int type, unsigned min, unsigned max);

typedef struct {
  Plug plug;
  int heard;
  uint64_t since, written;  // and for the microphone, what was read
  uint64_t born;
} Card;

static const char* in_folder(const char* name) {
  static _Thread_local char path[512];
  snprintf(path, sizeof path, "%s/%s", getenv("BGAME_SPEAKER"), name);
  return path;
}
static int forbidden(void) { return access(in_folder("forbidden"), F_OK) == 0; }
static int gone(void) { return access(in_folder("gone"), F_OK) == 0; }
static uint64_t now(void) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  return (uint64_t)t.tv_sec * 1000000000u + (uint64_t)t.tv_nsec;
}
static uint64_t played(Card* c) { return c->since ? (now() - c->since) * c->plug.rate / 1000000000u : 0; }

static int start(Plug* p) { ((Card*)p->private_data)->since = now(); return 0; }
static int stop(Plug* p) { ((Card*)p->private_data)->since = 0; return 0; }
static long pointer(Plug* p) {
  Card* c = p->private_data;
  return gone() || played(c) > c->written ? -EPIPE : (long)(played(c) % p->buffer_size);
}
static long transfer(Plug* p, const Area* a, Frames offset, Frames size) {
  Card* c = p->private_data;
  unsigned frame = a->step / 8;
  c->written += size;
  return write(c->heard, (char*)a->addr + a->first / 8 + offset * frame, size * frame) < 0 ? -errno : (long)size;
}
static long mic_pointer(Plug* p) {
  Card* c = p->private_data;
  return gone() ? -ENODEV : played(c) - c->written > p->buffer_size ? -EPIPE : (long)(played(c) % p->buffer_size);
}
static long mic_transfer(Plug* p, const Area* a, Frames offset, Frames size) {
  Card* c = p->private_data;
  uint64_t first = (c->since - c->born) * p->rate / 1000000000u + c->written;
  for (Frames i = 0; i < size; i++)
    for (unsigned k = 0; k < p->channels; k++) *(float*)((char*)a[k].addr + (a[k].first + (offset + i) * a[k].step) / 8) = (float)((first + i) % 16384) / 32768;
  c->written += size;
  return (long)size;
}
static int prepare(Plug* p) {
  Card* c = p->private_data;
  c->since = c->written = 0;
  return gone() ? -ENODEV : 0;
}
static int leave(Plug* p) {
  Card* c = p->private_data;
  close(c->heard);
  close(p->poll_fd);
  free(c);
  return 0;
}
static int revents(Plug* p, struct pollfd* fds, unsigned n, unsigned short* out) {
  Card* c = p->private_data;
  uint64_t ticks;
  if (n && fds[0].revents) (void)!read(p->poll_fd, &ticks, sizeof ticks);
  uint64_t done = played(c);
  *out = gone() || done >= c->written || c->written - done + p->period_size <= p->buffer_size ? POLLOUT : 0;
  return 0;
}
static int mic_revents(Plug* p, struct pollfd* fds, unsigned n, unsigned short* out) {
  Card* c = p->private_data;
  uint64_t ticks;
  if (n && fds[0].revents) (void)!read(p->poll_fd, &ticks, sizeof ticks);
  *out = gone() || played(c) - c->written >= p->period_size ? POLLIN : 0;
  return 0;
}
static const Calls MIC_CALLS = {.start = start, .stop = stop, .pointer = mic_pointer, .transfer = mic_transfer, .close = leave, .prepare = prepare, .poll_revents = mic_revents};
static const Calls CALLS = {.start = start, .stop = stop, .pointer = pointer, .transfer = transfer, .close = leave, .prepare = prepare, .poll_revents = revents};

static int create(void** pcm, const char* name, int stream, int mode, unsigned format, unsigned rate) {
  if (gone()) return -ENODEV;
  while (stream && access(in_folder("deaf"), F_OK) == 0) usleep(2000);
  if (stream && forbidden()) return -EACCES;
  Card* c = calloc(1, sizeof *c);
  c->born = now();
  c->heard = open(in_folder("heard"), O_WRONLY | O_CREAT | O_APPEND | O_CLOEXEC, 0600);
  int timer = timerfd_create(CLOCK_MONOTONIC, TFD_NONBLOCK | TFD_CLOEXEC);
  timerfd_settime(timer, 0, &(struct itimerspec){{0, 2000000}, {0, 2000000}}, NULL);
  c->plug = (Plug){.version = 0x010002, .name = "bgame's card for tests", .poll_fd = timer, .poll_events = POLLIN, .callback = stream ? &MIC_CALLS : &CALLS, .private_data = c};
  int error = snd_pcm_ioplug_create(&c->plug, name, stream, mode);
  if (error < 0) return error;
  snd_pcm_ioplug_set_param_list(&c->plug, 0, 2, (unsigned[]){0, 3});  // access: interleaved, mapped as ALSA's converters want it or not
  snd_pcm_ioplug_set_param_list(&c->plug, 1, 1, &format);
  snd_pcm_ioplug_set_param_list(&c->plug, 2, 1, (unsigned[]){2});  // channels
  snd_pcm_ioplug_set_param_list(&c->plug, 3, 1, &rate);
  snd_pcm_ioplug_set_param_minmax(&c->plug, 5, 1024, 1 << 20);  // bytes in the buffer
  *pcm = c->plug.pcm;
  return 0;
}

int bgame_card(void** pcm, const char* name, void* root, void* conf, int stream, int mode) { return create(pcm, name, stream, mode, 14, 48000); }
int bgame_card_cd(void** pcm, const char* name, void* root, void* conf, int stream, int mode) { return create(pcm, name, stream, mode, 2, 44100); }
char _bgame_card_dlsym_pcm_001, _bgame_card_cd_dlsym_pcm_001;
