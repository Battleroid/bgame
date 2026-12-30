// What bgame uses of libxcb and libxkbcommon, declared here so that a build needs neither's headers.
// With BGAME_SYSTEM_HEADERS the real ones come first: then a declaration here that differs is an error (proof/headers.sh).
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <sys/uio.h>

#ifdef BGAME_SYSTEM_HEADERS
#include <xcb/xcb.h>
#include <xcb/xcbext.h>
#include <xkbcommon/xkbcommon-compose.h>
#include <xkbcommon/xkbcommon.h>
// Ubuntu has no xkbcommon-x11.h without another package, so that one is checked only where it is.
#if __has_include(<xkbcommon/xkbcommon-x11.h>)
#include <xkbcommon/xkbcommon-x11.h>
#else
enum xkb_x11_setup_xkb_extension_flags { XKB_X11_SETUP_XKB_EXTENSION_NO_FLAGS = 0 };
#endif
#else
typedef struct xcb_connection_t xcb_connection_t;
typedef struct xcb_setup_t xcb_setup_t;
typedef struct xcb_extension_t xcb_extension_t;
typedef struct xcb_generic_error_t xcb_generic_error_t;
typedef struct xcb_generic_event_t xcb_generic_event_t;
typedef struct {
  size_t count;
  xcb_extension_t* ext;
  uint8_t opcode;
  uint8_t isvoid;
} xcb_protocol_request_t;
enum { XCB_REQUEST_CHECKED = 1 };

struct xkb_context;
struct xkb_keymap;
struct xkb_state;
struct xkb_compose_table;
struct xkb_compose_state;
enum xkb_context_flags { XKB_CONTEXT_NO_FLAGS = 0 };
enum xkb_log_level { XKB_LOG_LEVEL_CRITICAL = 10 };
enum xkb_keymap_compile_flags { XKB_KEYMAP_COMPILE_NO_FLAGS = 0 };
enum xkb_state_component { XKB_STATE_MODS_DEPRESSED = 1 };
enum xkb_compose_compile_flags { XKB_COMPOSE_COMPILE_NO_FLAGS = 0 };
enum xkb_compose_state_flags { XKB_COMPOSE_STATE_NO_FLAGS = 0 };
enum xkb_compose_status { XKB_COMPOSE_NOTHING, XKB_COMPOSE_COMPOSING, XKB_COMPOSE_COMPOSED, XKB_COMPOSE_CANCELLED };
enum xkb_compose_feed_result { XKB_COMPOSE_FEED_IGNORED, XKB_COMPOSE_FEED_ACCEPTED };
enum xkb_x11_setup_xkb_extension_flags { XKB_X11_SETUP_XKB_EXTENSION_NO_FLAGS = 0 };
#endif

xcb_connection_t* xcb_connect(const char* display, int* screen);
void xcb_disconnect(xcb_connection_t* c);
int xcb_connection_has_error(xcb_connection_t* c);
const xcb_setup_t* xcb_get_setup(xcb_connection_t* c);
uint32_t xcb_generate_id(xcb_connection_t* c);
int xcb_flush(xcb_connection_t* c);
int xcb_get_file_descriptor(xcb_connection_t* c);
unsigned int xcb_send_request(xcb_connection_t* c, int flags, struct iovec* vector, const xcb_protocol_request_t* request);
void* xcb_wait_for_reply(xcb_connection_t* c, unsigned int request, xcb_generic_error_t** error);
int xcb_poll_for_reply(xcb_connection_t* c, unsigned int request, void** reply, xcb_generic_error_t** error);
xcb_generic_event_t* xcb_poll_for_event(xcb_connection_t* c);

struct xkb_context* xkb_context_new(enum xkb_context_flags flags);
void xkb_context_unref(struct xkb_context* c);
void xkb_context_set_log_level(struct xkb_context* c, enum xkb_log_level level);
void xkb_keymap_unref(struct xkb_keymap* m);
struct xkb_state* xkb_state_new(struct xkb_keymap* m);
void xkb_state_unref(struct xkb_state* s);
enum xkb_state_component xkb_state_update_mask(struct xkb_state* s, uint32_t base, uint32_t latched, uint32_t locked,
                                               uint32_t group_base, uint32_t group_latched, uint32_t group_locked);
uint32_t xkb_state_key_get_one_sym(struct xkb_state* s, uint32_t key);
uint32_t xkb_state_key_get_utf32(struct xkb_state* s, uint32_t key);
struct xkb_compose_table* xkb_compose_table_new_from_locale(struct xkb_context* c, const char* locale,
                                                            enum xkb_compose_compile_flags flags);
void xkb_compose_table_unref(struct xkb_compose_table* t);
struct xkb_compose_state* xkb_compose_state_new(struct xkb_compose_table* t, enum xkb_compose_state_flags flags);
void xkb_compose_state_unref(struct xkb_compose_state* s);
enum xkb_compose_feed_result xkb_compose_state_feed(struct xkb_compose_state* s, uint32_t keysym);
void xkb_compose_state_reset(struct xkb_compose_state* s);
enum xkb_compose_status xkb_compose_state_get_status(struct xkb_compose_state* s);
int xkb_compose_state_get_utf8(struct xkb_compose_state* s, char* out, size_t len);

int xkb_x11_setup_xkb_extension(xcb_connection_t* c, uint16_t major, uint16_t minor, enum xkb_x11_setup_xkb_extension_flags flags,
                                uint16_t* major_out, uint16_t* minor_out, uint8_t* base_event_out, uint8_t* base_error_out);
int32_t xkb_x11_get_core_keyboard_device_id(xcb_connection_t* c);
struct xkb_keymap* xkb_x11_keymap_new_from_device(struct xkb_context* x, xcb_connection_t* c, int32_t device,
                                                  enum xkb_keymap_compile_flags flags);
