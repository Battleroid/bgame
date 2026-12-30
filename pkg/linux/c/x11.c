// The X server through libxcb, and what a key writes through libxkbcommon. Each function is there for one call. What the
// requests, replies and events say is put together and taken apart in Blood (src/x11/wire.blood).
#include "x11.h"

#include <dlfcn.h>
#include <stdlib.h>
#include <string.h>

#define XCB(F) \
  F(xcb_connect) F(xcb_disconnect) F(xcb_connection_has_error) F(xcb_get_setup) F(xcb_generate_id) F(xcb_flush) \
  F(xcb_send_request) F(xcb_wait_for_reply) F(xcb_poll_for_reply) F(xcb_poll_for_event) F(xcb_get_file_descriptor)
#define XKB(F) \
  F(xkb_context_new) F(xkb_context_unref) F(xkb_context_set_log_level) F(xkb_keymap_unref) F(xkb_state_new) \
  F(xkb_state_unref) F(xkb_state_update_mask) F(xkb_state_key_get_one_sym) F(xkb_state_key_get_utf32) \
  F(xkb_compose_table_new_from_locale) F(xkb_compose_table_unref) F(xkb_compose_state_new) F(xkb_compose_state_unref) \
  F(xkb_compose_state_feed) F(xkb_compose_state_reset) F(xkb_compose_state_get_status) F(xkb_compose_state_get_utf8)
#define XKB_X11(F) F(xkb_x11_setup_xkb_extension) F(xkb_x11_get_core_keyboard_device_id) F(xkb_x11_keymap_new_from_device)

#define FIELD(name) __typeof__(&name) name;
#define FIND(name) && (t.name = (__typeof__(&name))dlsym(lib, #name))

typedef struct { XCB(FIELD) } Xcb;
typedef struct { XKB(FIELD) } Xkb;
typedef struct { XKB_X11(FIELD) } XkbX11;

// They stay open until the program ends: other code in it may use them, too.
const Xcb* bgame_x11_load(const char* file) {
  static Xcb kept;
  Xcb t;
  void* lib = dlopen(file, RTLD_NOW | RTLD_LOCAL);
  return lib XCB(FIND) ? (kept = t, &kept) : NULL;
}
const Xkb* bgame_x11_xkb_load(const char* file) {
  static Xkb kept;
  Xkb t;
  void* lib = dlopen(file, RTLD_NOW | RTLD_LOCAL);
  return lib XKB(FIND) ? (kept = t, &kept) : NULL;
}
const XkbX11* bgame_x11_xkb_x11_load(const char* file) {
  static XkbX11 kept;
  XkbX11 t;
  void* lib = dlopen(file, RTLD_NOW | RTLD_LOCAL);
  return lib XKB_X11(FIND) ? (kept = t, &kept) : NULL;
}

// --- The connection --------------------------------------------------------------------------

// Never NULL, also when it failed: bgame_x11_broken says so. It has to be disconnected either way.
xcb_connection_t* bgame_x11_connect(const Xcb* x, const char* display, int32_t* screen) { return x->xcb_connect(display, screen); }
int32_t bgame_x11_file(const Xcb* x, xcb_connection_t* c) { return x->xcb_get_file_descriptor(c); }
void bgame_x11_disconnect(const Xcb* x, xcb_connection_t* c) { x->xcb_disconnect(c); }
int32_t bgame_x11_broken(const Xcb* x, xcb_connection_t* c) { return x->xcb_connection_has_error(c); }
const void* bgame_x11_setup(const Xcb* x, xcb_connection_t* c) { return x->xcb_get_setup(c); }
uint32_t bgame_x11_new_id(const Xcb* x, xcb_connection_t* c) { return x->xcb_generate_id(c); }
int32_t bgame_x11_flush(const Xcb* x, xcb_connection_t* c) { return x->xcb_flush(c); }

// `bytes` is a whole request. libxcb writes its length into it, and its number is the answer.
uint32_t bgame_x11_send(const Xcb* x, xcb_connection_t* c, uint8_t* bytes, size_t len, bool answered) {
  struct iovec parts[4] = {[2] = {bytes, len}};  // libxcb wants two free places before the first
  xcb_protocol_request_t request = {.count = 1, .opcode = bytes[0], .isvoid = !answered};
  return x->xcb_send_request(c, answered ? XCB_REQUEST_CHECKED : 0, parts + 2, &request);
}

// The answer, or the error the server sent in its place, or NULL when the connection broke. To be freed.
void* bgame_x11_answer(const Xcb* x, xcb_connection_t* c, uint32_t request) {
  xcb_generic_error_t* error = NULL;
  void* reply = x->xcb_wait_for_reply(c, request, &error);
  return reply ? reply : error;
}
// The same without waiting: NULL as well when it isn't there yet.
void* bgame_x11_answer_now(const Xcb* x, xcb_connection_t* c, uint32_t request) {
  void* reply = NULL;
  xcb_generic_error_t* error = NULL;
  x->xcb_poll_for_reply(c, request, &reply, &error);
  return reply ? reply : error;
}
void* bgame_x11_event(const Xcb* x, xcb_connection_t* c) { return x->xcb_poll_for_event(c); }
void bgame_x11_copy(const uint8_t* from, uint64_t at, uint8_t* out, size_t len) { memcpy(out, from + at, len); }
void bgame_x11_free(void* message) { free(message); }

// --- What a key writes -----------------------------------------------------------------------

struct xkb_context* bgame_x11_context(const Xkb* k) { return k->xkb_context_new(XKB_CONTEXT_NO_FLAGS); }
void bgame_x11_context_free(const Xkb* k, struct xkb_context* c) { k->xkb_context_unref(c); }
void bgame_x11_context_quiet(const Xkb* k, struct xkb_context* c) { k->xkb_context_set_log_level(c, XKB_LOG_LEVEL_CRITICAL); }

int32_t bgame_x11_xkb_setup(const XkbX11* k, xcb_connection_t* c) {
  return k->xkb_x11_setup_xkb_extension(c, 1, 0, XKB_X11_SETUP_XKB_EXTENSION_NO_FLAGS, NULL, NULL, NULL, NULL);
}
int32_t bgame_x11_keyboard(const XkbX11* k, xcb_connection_t* c) { return k->xkb_x11_get_core_keyboard_device_id(c); }
struct xkb_keymap* bgame_x11_keymap(const XkbX11* k, struct xkb_context* x, xcb_connection_t* c, int32_t keyboard) {
  return k->xkb_x11_keymap_new_from_device(x, c, keyboard, XKB_KEYMAP_COMPILE_NO_FLAGS);
}
void bgame_x11_keymap_free(const Xkb* k, struct xkb_keymap* m) { k->xkb_keymap_unref(m); }
struct xkb_state* bgame_x11_state(const Xkb* k, struct xkb_keymap* m) { return k->xkb_state_new(m); }
void bgame_x11_state_free(const Xkb* k, struct xkb_state* s) { k->xkb_state_unref(s); }
void bgame_x11_state_set(const Xkb* k, struct xkb_state* s, uint32_t base, uint32_t latched, uint32_t locked, uint32_t group_base,
                         uint32_t group_latched, uint32_t group_locked) {
  k->xkb_state_update_mask(s, base, latched, locked, group_base, group_latched, group_locked);
}
uint32_t bgame_x11_keysym(const Xkb* k, struct xkb_state* s, uint32_t key) { return k->xkb_state_key_get_one_sym(s, key); }
uint32_t bgame_x11_character(const Xkb* k, struct xkb_state* s, uint32_t key) { return k->xkb_state_key_get_utf32(s, key); }

// Keys that write nothing until the next one, such as an accent.
struct xkb_compose_table* bgame_x11_compose_table(const Xkb* k, struct xkb_context* c, const char* locale) {
  return k->xkb_compose_table_new_from_locale(c, locale, XKB_COMPOSE_COMPILE_NO_FLAGS);
}
void bgame_x11_compose_table_free(const Xkb* k, struct xkb_compose_table* t) { k->xkb_compose_table_unref(t); }
struct xkb_compose_state* bgame_x11_compose(const Xkb* k, struct xkb_compose_table* t) {
  return k->xkb_compose_state_new(t, XKB_COMPOSE_STATE_NO_FLAGS);
}
void bgame_x11_compose_free(const Xkb* k, struct xkb_compose_state* s) { k->xkb_compose_state_unref(s); }
void bgame_x11_compose_feed(const Xkb* k, struct xkb_compose_state* s, uint32_t keysym) { k->xkb_compose_state_feed(s, keysym); }
void bgame_x11_compose_reset(const Xkb* k, struct xkb_compose_state* s) { k->xkb_compose_state_reset(s); }
int32_t bgame_x11_compose_status(const Xkb* k, struct xkb_compose_state* s) { return k->xkb_compose_state_get_status(s); }
int32_t bgame_x11_compose_text(const Xkb* k, struct xkb_compose_state* s, char* out, size_t len) {
  return k->xkb_compose_state_get_utf8(s, out, len);
}
