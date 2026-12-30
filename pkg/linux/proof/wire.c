// The numbers in src/x11/wire.blood, front.blood and src/pads/, compared with the headers of X11 and the kernel. Only
// compiled, never run.
#include <stddef.h>
#include <stdint.h>
#include <X11/X.h>
#include <X11/Xatom.h>
#include <X11/Xproto.h>
#include <X11/cursorfont.h>
#include <X11/extensions/XI2.h>
#include <X11/extensions/XI2proto.h>
#include <X11/extensions/XKB.h>
#include <X11/extensions/XKBproto.h>
#include <X11/extensions/randr.h>
#include <X11/extensions/randrproto.h>
#include <linux/input.h>
#include <sys/inotify.h>

#define IS(a, b) _Static_assert((a) == (b), #a)
#define AT(type, field, at) _Static_assert(offsetof(type, field) == (at), #type "." #field)

IS(XA_ATOM, 4); IS(XA_CARDINAL, 6); IS(XA_RESOURCE_MANAGER, 23); IS(XA_STRING, 31); IS(XA_WINDOW, 33); IS(XA_WM_CLIENT_MACHINE, 36);
IS(XA_WM_HINTS, 35); IS(XA_WM_NAME, 39); IS(XA_WM_NORMAL_HINTS, 40); IS(XA_WM_SIZE_HINTS, 41); IS(XA_WM_CLASS, 67);

// Requests.
IS(X_CreateWindow, 1); IS(X_ChangeWindowAttributes, 2); IS(X_MapWindow, 8); IS(X_ConfigureWindow, 12); IS(X_GetGeometry, 14);
IS(X_InternAtom, 16); IS(X_ChangeProperty, 18); IS(X_GetProperty, 20); IS(X_SendEvent, 25); IS(X_GrabPointer, 26);
IS(X_UngrabPointer, 27); IS(X_QueryPointer, 38); IS(X_WarpPointer, 41); IS(X_SetInputFocus, 42); IS(X_GetInputFocus, 43);
IS(X_QueryKeymap, 44); IS(X_CreatePixmap, 53); IS(X_FreePixmap, 54); IS(X_CreateGC, 55); IS(X_FreeGC, 60);
IS(X_PolyFillRectangle, 70); IS(X_CreateCursor, 93); IS(X_SetSelectionOwner, 22); IS(X_GetSelectionOwner, 23); IS(X_ConvertSelection, 24);
IS(X_OpenFont, 45); IS(X_CloseFont, 46); IS(X_CreateGlyphCursor, 94); IS(X_QueryExtension, 98);
IS(X_XISelectEvents, 46); IS(X_XIQueryVersion, 47); IS(X_XIQueryDevice, 48); IS(X_kbSelectEvents, 1);
IS(XA_INTEGER, 19); IS(CWCursor, 0x4000); IS(XC_hand2, 60); IS(XC_xterm, 152); IS(CWEventMask, 0x800); IS(CWX | CWY | CWWidth | CWHeight, 0xf); IS(PropModeAppend, 2); IS(RevertToPointerRoot, 1);
IS(GrabModeAsync, 1); IS(GrabSuccess, 0); IS(ButtonPressMask | ButtonReleaseMask | PointerMotionMask, 0x4c);
AT(xCreateWindowReq, x, 12); AT(xCreateWindowReq, class, 22); AT(xCreateWindowReq, visual, 24); AT(xCreateWindowReq, mask, 28);
AT(xConfigureWindowReq, mask, 8); IS(sizeof(xConfigureWindowReq), 12);
AT(xChangePropertyReq, property, 8); AT(xChangePropertyReq, type, 12); AT(xChangePropertyReq, format, 16); AT(xChangePropertyReq, nUnits, 20);
AT(xGetPropertyReq, longOffset, 16); AT(xGetPropertyReq, longLength, 20); IS(sizeof(xGetPropertyReq), 24);
AT(xSendEventReq, eventMask, 8); AT(xSendEventReq, event, 12); IS(sizeof(xSendEventReq), 44);
AT(xGrabPointerReq, eventMask, 8); AT(xGrabPointerReq, pointerMode, 10); AT(xGrabPointerReq, keyboardMode, 11);
AT(xGrabPointerReq, confineTo, 12); AT(xGrabPointerReq, cursor, 16); IS(sizeof(xGrabPointerReq), 24);
AT(xWarpPointerReq, dstWid, 8); AT(xWarpPointerReq, dstX, 20); IS(sizeof(xWarpPointerReq), 24);
AT(xSetInputFocusReq, focus, 4); IS(sizeof(xSetInputFocusReq), 12);
AT(xCreatePixmapReq, drawable, 8); AT(xCreatePixmapReq, width, 12); AT(xCreateCursorReq, mask, 12); IS(sizeof(xCreateCursorReq), 32);
IS(sizeof(xPolyFillRectangleReq), 12); IS(sizeof(xRectangle), 8); IS(sizeof(xCreateGCReq), 16);
AT(xInternAtomReq, nbytes, 4); IS(sizeof(xInternAtomReq), 8); AT(xQueryExtensionReq, nbytes, 4); IS(sizeof(xQueryExtensionReq), 8);
IS(sizeof(xXISelectEventsReq), 12); AT(xXISelectEventsReq, num_masks, 8); IS(sizeof(xXIEventMask), 4); IS(XIAllMasterDevices, 1);
AT(xkbSelectEventsReq, deviceSpec, 4); AT(xkbSelectEventsReq, affectWhich, 6); AT(xkbSelectEventsReq, clear, 8);
AT(xkbSelectEventsReq, selectAll, 10); AT(xkbSelectEventsReq, affectMap, 12); AT(xkbSelectEventsReq, map, 14); IS(sizeof(xkbSelectEventsReq), 16);
IS(XkbUseCoreKbd, 0x100); IS(XkbNewKeyboardNotifyMask | XkbMapNotifyMask, 3); IS(XkbAllMapComponentsMask, 0xff);

AT(xSetSelectionOwnerReq, window, 4); AT(xSetSelectionOwnerReq, selection, 8); AT(xSetSelectionOwnerReq, time, 12);
AT(xConvertSelectionReq, requestor, 4); AT(xConvertSelectionReq, selection, 8); AT(xConvertSelectionReq, target, 12); AT(xConvertSelectionReq, property, 16); AT(xConvertSelectionReq, time, 20);
AT(xOpenFontReq, fid, 4); AT(xOpenFontReq, nbytes, 8); IS(sizeof(xOpenFontReq), 12); AT(xGetPropertyReq, delete, 1);
AT(xCreateGlyphCursorReq, source, 8); AT(xCreateGlyphCursorReq, mask, 12); AT(xCreateGlyphCursorReq, sourceChar, 16); AT(xCreateGlyphCursorReq, maskChar, 18);
AT(xCreateGlyphCursorReq, foreRed, 20); AT(xCreateGlyphCursorReq, backRed, 26); IS(sizeof(xCreateGlyphCursorReq), 32);

// Answers.
AT(xGetSelectionOwnerReply, owner, 8); AT(xGetPropertyReply, propertyType, 8); AT(xGetPropertyReply, bytesAfter, 12); AT(xError, resourceID, 4);
IS(X_Reply, 1); AT(xGenericReply, length, 4);
AT(xGetPropertyReply, format, 1); AT(xGetPropertyReply, nItems, 16); IS(sizeof(xGetPropertyReply), 32);
AT(xInternAtomReply, atom, 8); AT(xQueryExtensionReply, present, 8); AT(xQueryExtensionReply, major_opcode, 9); AT(xQueryExtensionReply, first_event, 10);
AT(xQueryPointerReply, rootX, 16); AT(xQueryPointerReply, rootY, 18); AT(xGrabPointerReply, status, 1); AT(xQueryKeymapReply, map, 8);
AT(xGetGeometryReply, x, 12); AT(xGetGeometryReply, y, 14); AT(xGetGeometryReply, width, 16); AT(xGetGeometryReply, height, 18);
AT(xXIQueryVersionReply, major_version, 8); AT(xXIQueryDeviceReply, num_devices, 8); IS(sizeof(xXIQueryDeviceReply), 32);
AT(xXIDeviceInfo, use, 2); AT(xXIDeviceInfo, num_classes, 6); AT(xXIDeviceInfo, name_len, 8); IS(sizeof(xXIDeviceInfo), 12); IS(XIMasterPointer, 1);
// xcb_setup_t begins with the 8 bytes of xConnSetupPrefix.
AT(xConnSetupPrefix, length, 6); IS(sizeof(xConnSetupPrefix), 8); IS(8 + offsetof(xConnSetup, nbytesVendor), 24);
IS(8 + offsetof(xConnSetup, numRoots), 28); IS(8 + offsetof(xConnSetup, numFormats), 29); IS(8 + sizeof(xConnSetup), 40); IS(sizeof(xPixmapFormat), 8);
AT(xWindowRoot, pixWidth, 20); AT(xWindowRoot, pixHeight, 22); AT(xWindowRoot, nDepths, 39); IS(sizeof(xWindowRoot), 40);
AT(xDepth, nVisuals, 2); IS(sizeof(xDepth), 8); IS(sizeof(xVisualType), 24);

// Events.
IS(FocusIn, 9); IS(FocusOut, 10); IS(DestroyNotify, 17); IS(UnmapNotify, 18); IS(MapNotify, 19); IS(ConfigureNotify, 22);
IS(PropertyNotify, 28); IS(SelectionClear, 29); IS(SelectionRequest, 30); IS(SelectionNotify, 31); IS(PropertyNewValue, 0); IS(PropertyDelete, 1);
AT(xEvent, u.property.state, 16); AT(xEvent, u.selectionClear.time, 4); AT(xEvent, u.selectionClear.window, 8); AT(xEvent, u.selectionClear.atom, 12);
AT(xEvent, u.selectionRequest.time, 4); AT(xEvent, u.selectionRequest.owner, 8); AT(xEvent, u.selectionRequest.requestor, 12);
AT(xEvent, u.selectionRequest.selection, 16); AT(xEvent, u.selectionRequest.target, 20); AT(xEvent, u.selectionRequest.property, 24);
AT(xEvent, u.selectionNotify.time, 4); AT(xEvent, u.selectionNotify.requestor, 8); AT(xEvent, u.selectionNotify.selection, 12);
AT(xEvent, u.selectionNotify.target, 16); AT(xEvent, u.selectionNotify.property, 20);
 IS(ClientMessage, 33); IS(MappingNotify, 34); IS(GenericEvent, 35);
IS(StructureNotifyMask, 0x20000); IS(SubstructureNotifyMask | SubstructureRedirectMask, 0x180000); IS(FocusChangeMask, 0x200000); IS(PropertyChangeMask, 0x400000);
AT(xEvent, u.u.detail, 1); AT(xEvent, u.focus.mode, 8); IS(NotifyGrab, 1); IS(NotifyUngrab, 2); IS(NotifyPointer, 5);
AT(xEvent, u.destroyNotify.window, 8); AT(xEvent, u.unmapNotify.window, 8); AT(xEvent, u.mapNotify.window, 8);
AT(xEvent, u.configureNotify.window, 8); AT(xEvent, u.configureNotify.width, 20); AT(xEvent, u.configureNotify.height, 22);
AT(xEvent, u.property.window, 4); AT(xEvent, u.property.atom, 8); AT(xEvent, u.property.time, 12);
AT(xEvent, u.clientMessage.u.l.type, 8); AT(xEvent, u.clientMessage.u.l.longs0, 12); AT(xEvent, u.clientMessage.u.l.longs4, 28);
AT(xError, errorCode, 1); AT(xError, majorCode, 10); AT(xGenericEvent, extension, 1); AT(xGenericEvent, length, 4); AT(xGenericEvent, evtype, 8);
IS(XI_DeviceChanged, 1); IS(XI_KeyPress, 2); IS(XI_KeyRelease, 3); IS(XI_ButtonPress, 4); IS(XI_ButtonRelease, 5); IS(XI_Motion, 6); IS(XI_Enter, 7); IS(XI_RawMotion, 17);
IS(XIKeyRepeat, 0x10000); IS(XIPointerEmulated, 0x10000); IS(Mod1Mask | Mod4Mask, 0x48);
AT(xXIDeviceEvent, time, 12); AT(xXIDeviceEvent, detail, 16); AT(xXIDeviceEvent, event, 24); AT(xXIDeviceEvent, event_x, 40); AT(xXIDeviceEvent, event_y, 44);
AT(xXIDeviceEvent, buttons_len, 48); AT(xXIDeviceEvent, valuators_len, 50); AT(xXIDeviceEvent, flags, 56); AT(xXIDeviceEvent, mods, 60);
AT(xXIDeviceEvent, group, 76); IS(sizeof(xXIDeviceEvent), 80); AT(xXIModifierInfo, effective_mods, 12); AT(xXIGroupInfo, locked_group, 2);
AT(xXIRawEvent, time, 12); AT(xXIRawEvent, valuators_len, 22); IS(sizeof(xXIRawEvent), 32); IS(sizeof(FP3232), 8); AT(FP3232, frac, 4);
AT(xXIDeviceChangedEvent, num_classes, 16); IS(sizeof(xXIDeviceChangedEvent), 32);
IS(XIValuatorClass, 2); IS(XIScrollClass, 3); IS(XIScrollTypeHorizontal, 2); IS(XIModeAbsolute, 1);
AT(xXIValuatorInfo, number, 6); AT(xXIValuatorInfo, min, 12); AT(xXIValuatorInfo, max, 20); AT(xXIValuatorInfo, value, 28); AT(xXIValuatorInfo, mode, 40); IS(sizeof(xXIValuatorInfo), 44);
AT(xXIScrollInfo, number, 6); AT(xXIScrollInfo, scroll_type, 8); AT(xXIScrollInfo, increment, 16); IS(sizeof(xXIScrollInfo), 24);

// Screens.
IS(X_TranslateCoords, 40); IS(X_RRQueryVersion, 0); IS(X_RRSelectInput, 4); IS(X_RRSetScreenSize, 7); IS(X_RRGetOutputInfo, 9);
IS(X_RRGetOutputProperty, 15); IS(X_RRGetCrtcInfo, 20); IS(X_RRSetCrtcConfig, 21); IS(X_RRGetScreenResourcesCurrent, 25); IS(X_RRGetOutputPrimary, 31);
IS(RRScreenChangeNotifyMask | RRCrtcChangeNotifyMask | RROutputChangeNotifyMask, 7); IS(RRScreenChangeNotify, 0); IS(RRNotify, 1);
IS(RR_Interlace, 0x10); IS(RR_DoubleScan, 0x20); IS(RR_Rotate_90 | RR_Rotate_270, 0xa); IS(RR_Disconnected, 1); IS(RRSetConfigSuccess, 0);
AT(xWindowRoot, windowId, 0); AT(xWindowRoot, mmWidth, 24); AT(xWindowRoot, mmHeight, 26); AT(xTranslateCoordsReply, dstX, 12); AT(xTranslateCoordsReply, dstY, 14);
AT(xRRQueryVersionReply, majorVersion, 8); AT(xRRQueryVersionReply, minorVersion, 12); AT(xRRGetOutputPrimaryReply, output, 8);
AT(xRRGetScreenResourcesReply, configTimestamp, 12); AT(xRRGetScreenResourcesReply, nCrtcs, 16); AT(xRRGetScreenResourcesReply, nOutputs, 18); AT(xRRGetScreenResourcesReply, nModes, 20);
AT(xRRModeInfo, width, 4); AT(xRRModeInfo, height, 6); AT(xRRModeInfo, dotClock, 8); AT(xRRModeInfo, hTotal, 16); AT(xRRModeInfo, vTotal, 24); AT(xRRModeInfo, modeFlags, 28); IS(sizeof(xRRModeInfo), 32);
AT(xRRGetOutputInfoReply, crtc, 12); AT(xRRGetOutputInfoReply, connection, 24); AT(xRRGetOutputInfoReply, nCrtcs, 26); AT(xRRGetOutputInfoReply, nModes, 28);
AT(xRRGetOutputInfoReply, nClones, 32); AT(xRRGetOutputInfoReply, nameLength, 34); IS(sizeof(xRRGetOutputInfoReply), 36);
AT(xRRGetCrtcInfoReply, x, 12); AT(xRRGetCrtcInfoReply, width, 16); AT(xRRGetCrtcInfoReply, mode, 20); AT(xRRGetCrtcInfoReply, rotation, 24); AT(xRRGetCrtcInfoReply, nOutput, 28); IS(sizeof(xRRGetCrtcInfoReply), 32);
AT(xRRSetCrtcConfigReq, crtc, 4); AT(xRRSetCrtcConfigReq, configTimestamp, 12); AT(xRRSetCrtcConfigReq, x, 16); AT(xRRSetCrtcConfigReq, mode, 20); AT(xRRSetCrtcConfigReq, rotation, 24); IS(sizeof(xRRSetCrtcConfigReq), 28);
AT(xRRSetScreenSizeReq, width, 8); AT(xRRSetScreenSizeReq, widthInMillimeters, 12); IS(sizeof(xRRSetScreenSizeReq), 20); IS(sizeof(xRRSelectInputReq), 12);
AT(xRRGetOutputPropertyReq, longLength, 20); IS(sizeof(xRRGetOutputPropertyReq), 28);

// Gamepads.
IS(EV_KEY, 1); IS(EV_ABS, 3); IS(SYN_REPORT, 0); IS(SYN_DROPPED, 3); IS(BTN_SOUTH, 0x130); IS(BTN_EAST, 0x131); IS(BTN_X, 0x133); IS(BTN_NORTH, 0x133);
IS(BTN_Y, 0x134); IS(BTN_WEST, 0x134); IS(BTN_TL, 0x136); IS(BTN_TR, 0x137); IS(BTN_TL2, 0x138); IS(BTN_TR2, 0x139); IS(BTN_SELECT, 0x13a); IS(BTN_START, 0x13b);
IS(BTN_THUMBL, 0x13d); IS(BTN_THUMBR, 0x13e); IS(BTN_DPAD_UP, 0x220); IS(BTN_DPAD_DOWN, 0x221); IS(BTN_DPAD_LEFT, 0x222); IS(BTN_DPAD_RIGHT, 0x223);
IS(ABS_X, 0); IS(ABS_Y, 1); IS(ABS_Z, 2); IS(ABS_RX, 3); IS(ABS_RY, 4); IS(ABS_RZ, 5); IS(ABS_GAS, 9); IS(ABS_BRAKE, 10); IS(ABS_HAT0X, 16); IS(ABS_HAT0Y, 17);
IS(KEY_MAX / 8 + 1, 96); IS(sizeof(struct input_event), 24); AT(struct input_event, type, 16); AT(struct input_event, code, 18); AT(struct input_event, value, 20);
IS(sizeof(struct input_absinfo), 24); AT(struct input_absinfo, minimum, 4); AT(struct input_absinfo, maximum, 8); AT(struct input_id, vendor, 2); IS(sizeof(struct input_id), 8);
IS(EVIOCGID, 0x80000000 | 8 << 16 | 0x4500 | 0x02); IS(EVIOCGKEY(96), 0x80000000 | 96 << 16 | 0x4500 | 0x18);
IS(EVIOCGBIT(EV_ABS, 8), 0x80000000 | 8 << 16 | 0x4500 | 0x23); IS(EVIOCGABS(5), 0x80000000 | 24 << 16 | 0x4500 | 0x45);
IS(IN_ATTRIB, 4); IS(IN_CREATE, 0x100);

// The kernel's keys as src/x11/keys.blood has them, the ones whose numbers don't follow each other.
IS(KEY_ESC, 1); IS(KEY_MINUS, 12); IS(KEY_BACKSPACE, 14); IS(KEY_Q, 16); IS(KEY_ENTER, 28); IS(KEY_A, 30); IS(KEY_SEMICOLON, 39); IS(KEY_GRAVE, 41);
IS(KEY_BACKSLASH, 43); IS(KEY_Z, 44); IS(KEY_SLASH, 53); IS(KEY_KPASTERISK, 55); IS(KEY_SPACE, 57); IS(KEY_F1, 59); IS(KEY_F10, 68); IS(KEY_KP7, 71);
IS(KEY_KPDOT, 83); IS(KEY_102ND, 86); IS(KEY_F11, 87); IS(KEY_KPENTER, 96); IS(KEY_RIGHTCTRL, 97); IS(KEY_KPSLASH, 98); IS(KEY_SYSRQ, 99); IS(KEY_RIGHTALT, 100);
IS(KEY_HOME, 102); IS(KEY_UP, 103); IS(KEY_PAGEUP, 104); IS(KEY_LEFT, 105); IS(KEY_RIGHT, 106); IS(KEY_END, 107); IS(KEY_DOWN, 108); IS(KEY_PAGEDOWN, 109);
IS(KEY_INSERT, 110); IS(KEY_DELETE, 111); IS(KEY_PAUSE, 119); IS(KEY_LEFTMETA, 125); IS(KEY_RIGHTMETA, 126); IS(KEY_COMPOSE, 127);
