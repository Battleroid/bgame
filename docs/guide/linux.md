# Linux

`pkg/linux/`: layers for the window, input, gamepads, sound, the microphone, the clock and Vulkan's surface. X11, also on Wayland through Xwayland, and ALSA. The libraries are opened while the program runs, so building needs no development packages.

```blood
provide { bgame_linux.System, std.sys.Threads.Live } {
    provide { bgame_linux.Desktop, bgame.Window.Hosted, bgame_linux.Sound, bgame.Audio.Hosted, bgame_linux.Microphone, bgame.Mic.Hosted, bgame_linux.ThreadPlaces, bgame.ThreadPlaces.Hosted, bgame_linux.Time } { game() }
}
```

| Where | What |
|---|---|
| `c/` | one short function for each call into a library or the kernel, and the tables of the opened libraries. A new one goes into `symbols` in `package.blood`, too |
| `src/x11/wire.blood`, `front.blood` | bytes to and from the server, and what they mean for the game. Pure, tested without a server |
| `src/x11/screens.blood` | screens and their modes |
| `src/x11/board.blood` | the clipboard. Pure, too |
| `src/x11/link.blood`, `desk.blood`, `text.blood` | the connection, the window, and characters from keys |
| `src/folder.blood` | `Program`: the program's own folder, from `/proc/self/exe`. Through a link it is the folder of the real file |
| `src/notice.blood` | `NoMessageBox`: `Notice`, which always fails with `Unsupported` |
| `src/pads/` | `pad.blood` turns the kernel's events into the contract's, `pads.blood` reads them |
| `src/sound/` | `voice.blood` is the thread, `sound.blood` the layer, `mic.blood` both for the microphone |
| `examples/look/` | a program to see and hear it: `look window 10`, `tour`, `tone 2`, `surface` |

## Window and input

- **Blood speaks X11 itself.** libxcb only carries the bytes. Structures from Xlib or xcb never cross into Blood.
- **Keys, buttons, wheels and motion come from XInput 2.2.** Without it the window doesn't open (`Unsupported`).
- **Text needs libxkbcommon and libxkbcommon-x11.** Without them, keys work and `Typed` never comes. Accents that wait for the next letter work; input methods, as for Chinese or Japanese, don't.
- **The server sends raw motion twice** while the pointer is held. `Twins` drops the second copy.
- **The click that brings the focus** isn't told to the game.
- **Covering a screen** is asked of the window manager, or done by the window itself where there is none. When a window manager changes it by itself, `_NET_WM_STATE` says so and the game gets `ModeChanged`. For a second after `set_mode` nothing is said about it, for no answer names the wish it belongs to. If the property then differs from what the game asked for, that is a `ModeChanged`, too: the window manager didn't do it, or somebody else changed it. With one that can't do it `set_mode` fails `Unsupported`.
- **`hide` withdraws the window** as the ICCCM wants it: unmapped, and a made-up `UnmapNotify` to the root, or a window manager that had minimized it would keep its button. The window manager then forgets its state, so `show` writes `_NET_WM_STATE` again, as for a new window, and asks for fullscreen once more when the window is there: a slow one may have cleared the property in between. Neither waits for an answer. Only a window manager played by the test has seen it.
- **The clipboard is a selection:** the window owns `CLIPBOARD` and hands its text to whoever asks, so the text is gone when the window is closed, unless the desktop has a program that keeps it. The window gives and takes `UTF8_STRING` only; a program that has nothing but Latin-1 counts as one without text. Long texts come in pieces (`INCR`), and go whole, for they are shorter than the longest request. Another program has 1.5 s for its answer, of which a frame counts 0.1 s at most. `MULTIPLE`, which the ICCCM wants of every owner, is refused. Tried against a second connection in the test, never against a real program.
- **Shapes of the cursor:** the arrow is the desktop's own. Hand and text come from the font of cursors that every server has, so they don't follow the desktop's theme. That would take libxcb-cursor.
- **A game that takes no input** for 4096 events gets `AllReleased` instead, and events whose other half is gone are dropped. Moves of a stick are put together, those of a trigger aren't.
- **Scale** is `Xft.dpi` divided by 96.
- **Gamepads** are read from `/dev/input/event*` where the person may, and found when plugged in. X and Y are swapped for all but Sony's and Nintendo's, since the kernel's names for them don't agree with where they lie. Only made-up events have tested this, never a real gamepad.

## Screens and modes

- **RandR 1.3, spoken by Blood** (`src/x11/screens.blood`). Without it there is one screen without modes. Two outputs that show the same count as one.
- **`Fullscreen` sets the mode of the screen's CRTC,** and makes the desktop larger where the mode needs it. Other screens stay where they are, so a mode larger than the usual one may show a part of its neighbor.
- **The game's own `poll` takes the screen and gives it back.** Without the focus that happens after 0.2 s, for a window manager takes the focus for moments, and the window is minimized. A game that hangs keeps the screen until it ends.
- **The X server doesn't give a screen back when a program dies.** So while one is taken a shell waits, `bgame-screen` (`bgame_linux_guard` in `c/linux.c`), with a connection of its own and the bytes that put everything right. It sends them when the socket to the game closes. A shell and not a copy of the game, whose memory that would hold. If it can't start, the game has its screen all the same.
- To cover another screen than the one it's on the window is moved there first, since a window manager covers the one a window is on. `_NET_FRAME_EXTENTS` is taken off its place.
- Tried on `xvfb-run`'s one screen, without a window manager, with modes that the tests add. Not tried: a window manager, two screens, one that is unplugged, Xwayland. Killed by hand with three signals, and the screen was back each time.

## Messages without a window

`Notice` can't be shown. X11 has no message box, and the programs that show one (`zenity`, `kdialog`, `xmessage`) aren't on every system and would need the right to start programs. A box of our own would take a window with letters from the server's built-in font, which has no more than Latin-1 and doesn't scale, and a button. So a game writes the message to the error output instead, where a terminal or the desktop's log has it.

## Screen readers

Nothing yet. Orca and others listen on a D-Bus of their own (AT-SPI), not to X11. One sentence would take: asking `org.a11y.Bus` on the session bus for the address of that other bus and connecting to it; registering as a program with `org.a11y.atspi.Registry`; answering for at least two objects, the program and its window, what they are called and what they are; and sending the signal `Announcement` from the window, which only newer readers know. That is a client for D-Bus in Blood, over a Unix socket the kernel layer would have to open, or libdbus opened at run time as libxcb is. Written from the documentation, nothing of it tried.

## Sound

- **A `std.sys.Thread`, not a task of `std.tasks`,** which ends with the block that started it. While it plays it only looks at atomic numbers and asks ALSA. While it is paused it sleeps on an eventfd.
- 40 ms lie in the device, in periods of about 10 ms. The ring of `bgame.Audio` comes on top.
- `AudioFeed.delay` adds what `snd_pcm_avail_delay` says to the ring. ALSA's `null` and some sound servers leave out what is behind them.
- **No place before other threads,** neither for one that feeds nor for a game's loop: `ThreadPlaces.take` is always `Unsupported`, because that takes rights a person usually doesn't have. A game that feeds takes a larger ring.
- After an underrun it goes on and counts it. When the device goes, the state is `Lost`, the ring is kept, and it looks for a device twice a second.
- ALSA's `null` takes everything at once, so there the thread goes by the clock, or it would eat the ring and a whole processor. A real device makes the thread wait, and that counts alone.

## The microphone

- **Nothing takes out an echo or noise,** and `Mic.effects` says `Missing` for all three. A sound server may do it before ALSA sees the sound, if the person set that up. A game should offer to talk only while a key is held.
- `list` is what ALSA's settings show a person that can listen, with `default` as the default one. Which device that is, ALSA doesn't tell. A sound server moves the open stream by itself when it changes, and nobody hears of it.
- `start` lets the thread open the microphone, and `stop` lets go of it. The game waits for neither, and a thread whose device doesn't answer is set aside, as on Windows (`windows-audio.md`). 40 ms fit into the device's buffer, and it is emptied every 10.
- **`Mic.changes`** follows the files in `/dev/snd` by inotify and without a thread. A card counts several times: when the file of its microphone comes, when its control file does, and when udev lets people use them, for ALSA lists it only after that. What only a sound server has, such as headphones over Bluetooth, has no file there and isn't counted. Neither is another device behind `default`, for ALSA tells nobody. The list doesn't change by it either: its default one is always the entry `default`, under the same name.
- `Blocked` is `EPERM` or `EACCES`: the person may not use the device. There are no other privacy settings here.
- **After the device ran over it goes on,** and says how much was missed by the clock, so not to the sample.
- **`snd_pcm_avail_delay` and `snd_pcm_wait` can both answer well for a device that is gone or ran over,** again and again: the state is what counts.

## The clock

`wait_until` sleeps until 0.5 ms before the time, with the thread's timer slack at 1 ns, and then asks for the time until it has come. 200 waits of 2.5 ms, in WSL 2 on a busy desktop, how late in microseconds:

| | middle | 99th of 100 | last |
|---|---|---|---|
| the kernel alone | 106 | 316 | 351 |
| slack 1 ns, no asking | 54 | 126 | 142 |
| asking for 0.1 ms | 0.06 | 85 | 90 |
| **asking for 0.5 ms** | **0.06** | **9** | **53** |

At 60 frames a second that is 3% of a core. A computer with more to do than it has cores for is late by milliseconds either way. Measure again: `blood test --tag measure --show-output`.

## Proving it

`bash pkg/linux/proof/prove.sh` runs everything that needs a screen, speakers or Vulkan, on ones that exist only in memory. A name runs one part: `window`, `sound`, `surface`, `headers`. `BLOOD`, `BLOOD_CC` and `VK_DRIVER_FILES` say what to use. Its servers run with `-noreset`: an X server whose last program leaves starts over, and hangs up on whoever connects meanwhile, which looks as if no server were there. A program that opens a second window after its first has to expect that from a bare `xvfb-run`; on a desktop somebody is always connected.

- Tests for a screen have `@tag("desktop")`, for sound `@tag("sound")`, both with `@target(os: "linux")`. A plain `blood test` on Linux needs `--skip-tag` for each of them and for `measure`.
- Desktop tests share the server's keyboard, so `hand_open` lets one run at a time.
- `speaker.c` is a sound card that writes down what it is given, and a microphone that hears numbers. ALSA loads it as a plugin.
- `headers.sh` compares what is declared here with the real headers, and says which it didn't find. `--all` makes that a failure.

## Traps

- **What `dlerror` returned doesn't live until Blood has copied it:** Blood's runtime may call `dlsym` in between, which frees it. `bgame_linux_library_words` copies it in C.
- A client that uses XKB gets no `MappingNotify` from the core protocol any more, only XKB's own events.
- With a display such as `:9` that isn't there, libxcb tries the network next, which can take a minute. `unix/:9` doesn't.
- An opened library stays open until the program ends, since other code may use it.
