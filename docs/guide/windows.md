# Windows: window, input, clock

`bgame_windows.window`, in `pkg/windows/src/window/`, for Windows 10 1803 and newer.

```blood
provide { bgame_windows.window.Win, bgame_windows.window.Ticks } {
    provide { bgame_windows.window.Driver, bgame_windows.window.Time, bgame.Window.Hosted } { game() }
}
```

`Driver` is `WindowDriver`, `InputEvents`, `Win32Platform` and `VkPlatform`; `Time` is `Clock`. `Win` and `Ticks` are the calls to Windows, which only the program may give.

| File | What |
|---|---|
| `window.c`, `vulkan.c`, `clock.c` | one function for each call, and what only C can be: the window's procedure and its thread |
| `native.blood` | the same calls as Blood sees them |
| `read.blood`, `keys.blood`, `text.blood` | messages to events. Pure, so tested without a window |
| `desk.blood`, `layers.blood` | what is asked of Windows and when, and the layer |
| `clock.blood` | `Time` |

`pkg/windows/src/thread/` holds the places for a game's threads, for the loop (below) and for sound (`windows-audio.md`).

`examples/window` writes everything that happens as text: `blood build window.main -o build/window.exe`.

## Two threads

Windows keeps the thread of a window for itself while somebody drags it. So each window has a thread that does nothing but its messages, and the game's thread never waits for it in `poll`.

- The procedure puts messages into a ring with room for 8192, without a lock. `poll` empties it when it has no event left. `desk.blood` never calls something in `take_in` that waits for the other thread: only `post`. Opening, titles, fullscreen and capture do wait, for the time of a message.
- **When the ring is full,** messages are counted, not kept. Then the program hears `FocusLost` and `AllReleased`, size, scale and focus are asked for anew, and `FocusGained` follows if it has that. So a capture ends, too. A click on the close button may be lost that way.
- 4096 input events wait for `InputEvents.next` at most. A program that takes none finds an `AllReleased`, the pads that came and went, and what came after.
- The procedure answers by itself what can't wait: the size after a change of scale, the capture of the mouse while a button is down, the hidden cursor, and giving the cursor back when the focus goes. The last also works while the game hangs.
- **Windows delivers what is sent before what is posted.** So each capture has a number: a `LET_GO` that was posted for one can't end the next. `COVER` asks whether the window still has no frame when it arrives, for the same reason.
- `capture_cursor` is refused while an event still waits that says the focus went, so that `Window.Hosted` and Windows agree.

## What Windows does and nobody expects

- **Print Screen** only says when it goes up. **Pause** and Num Lock share a number; only one is marked as extended.
- **AltGr** comes as left Control and right Alt with the same time. It's told as `AltRight` alone.
- **Two Shifts at once:** the first that goes up isn't told. `take_in` asks for both while one is down.
- **A second button** makes `SetCapture` send `WM_CAPTURECHANGED` from the window to itself. That one is no loss.
- `SetWindowPlacement` takes the focus with `SW_SHOWNORMAL` and `SW_SHOWNOACTIVATE`, but not with `SW_SHOWNA`.
- A minimized window keeps no new size. A fullscreen one is fitted to its screen when it comes back.
- `ClipCursor` alone moves the cursor only when the mouse moves next.
- `MapVirtualKey` gives the arrows the places of the number pad.
- **A program that starts in the background doesn't get the focus,** so no `FocusGained` comes. Wait for it before `capture_cursor`.

## Pads

Through XInput, so four at most, and only pads that speak it. Asking for one that isn't there is slow, so the window's thread does that, once a second. Pads that are there are read in each `poll` that finds nothing left. A button that is already down when a pad comes, or when the focus does, counts from its next press.

## Clock

`now` is `QueryPerformanceCounter`. `wait_until` sleeps on a high-resolution timer until 1.5 ms before the time, then looks at the clock until it's there, which costs up to a tenth of a core at 60 frames a second. Measured on Windows 11 while other programs were building:

| How late | half of them | 99 of 100 | worst of 1000 |
|---|---|---|---|
| `Sleep(5)` | 9.9 ms | 11.2 ms | 14.0 ms |
| high-resolution timer, 5.3 ms | 0.27 ms | 0.75 ms | 2.7 ms |
| high-resolution timer, 2 ms | 0.51 ms | 1.15 ms | 2.0 ms |

`wait_until` itself: 0.6 us late on average over 600 frames, 242 us at worst. With every core busy, 29 us on average over 300 frames and 2.5 ms at worst: then Windows gives the core to somebody else.

## The place of the loop

With every core busy, Windows lets a loop wait for its turn. So the loop's thread asks to go before others:

```blood
provide { …, bgame_windows.thread.Threads, bgame_windows.thread.Places, bgame.ThreadPlaces.Hosted } { game() }

let place = bgame.ThreadPlaces.take(.Loop)          // on the thread of the loop, before its first round
defer bgame.ThreadPlaces.leave(move place)
```

600 rounds of 16.67 ms beside a busy thread for each of 32 cores, in turn, twice each (`examples/pace`). In ms, the worse of the two:

| Work in a round | Waits late, 99 of 100 | longest | From picture to picture, 99 of 100 |
|---|---|---|---|
| 1 ms, no place | 17.2 | 65.8 | 33.7 |
| 1 ms, with it | 0.05 | 0.12 | 16.8 |
| 10 ms, no place | 58.9 | 63.5 | 98.9 |
| 10 ms, with it | 0.00 | 16.2 | 18.5 |
| 14 ms, no place | 62.8 | 66.2 | 140.8 |
| 14 ms, with it | 0.03 | 0.09 | 17.4 |
| 5 ms and a picture through D3D12, no place | 38.1 | 50.3 | 71.3 |
| 5 ms and a picture through D3D12, with it | 0.07 | 0.92 | 17.3 |

On a quiet computer, 5 ms of work give 17.1 to 17.4 ms with and without. With the place a single round in 1200 was still 16 ms late once: it makes waiting rare, not impossible.

**It is `THREAD_PRIORITY_ABOVE_NORMAL`,** one step more than normal, for this thread alone. What else there is, tried with a small C program: a loop with 14 ms of work beside 32 busy threads of another program, and then a loop that never pauses, on the same core as a "Pro Audio" thread and a normal one that both wake 60 times a second:

| | Picture to picture, 99 of 100 | Sound late, 99 of 100 | The normal one late, at most |
|---|---|---|---|
| nothing | 62.6 ms | 0.0 ms | 0.04 s |
| **`ABOVE_NORMAL`** | 17.0 ms | 0.0 ms | 0.2 to 0.3 s |
| `HIGHEST` | 17.8 ms | 0.0 ms | 0.1 to 0.3 s |
| `TIME_CRITICAL` | not tried | 0.0 ms | 5.8 s |
| MMCSS "Games", with any `AvSetMmThreadPriority` | 31.0 ms | 1.9 ms | 0.2 s |

- **`HIGHEST` gains nothing,** so the smaller step is enough. `TIME_CRITICAL` starves normal threads.
- **MMCSS "Games" is for short work.** Windows sets such threads back for 2 ms of every 10, so long rounds slip a picture, and "Pro Audio" on the same core gets late with them.
- **That core is the worst case.** With the others free to take over, a loop of 20 ms work without a pause changed nothing for anybody else: a message to its window was answered within 0.3 ms in 99 of 100 cases, with and without the place, a normal thread of another program was as late as before, and the sound driver's device never ran dry.
- **Only this thread goes first.** A loop that waits for its own tasks is as late as they are. While it waits it may run one of them itself, with its place; a `take(.Sound)` in that one is `HasOne`.
- `leave` puts back the priority from before. One that was already higher stays as it is.

## Tests

Each window of a test is on a desktop of its own (`CreateDesktop`), which nobody sees: `Unseen` in `window_tests.blood`. On the real one a window under the cursor gets `WM_MOUSEMOVE`, and may get the focus when another closes, so a test there fails now and then. Pads aren't read in tests, for they belong to no desktop. A window opens on the desktop of the thread that asks for it.

One test needs the real desktop, because it holds the cursor. It runs only when the PC was left alone for a minute, and says so otherwise.
