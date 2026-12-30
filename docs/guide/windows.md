# Windows: window, input, clock

`bgame_windows.window`, in `pkg/windows/src/window/`, for Windows 10 1803 and newer.

```blood
provide { bgame_windows.window.Win, bgame_windows.window.Ticks } {
    provide { bgame_windows.window.Driver, bgame_windows.window.Time, bgame.Window.Hosted } { game() }
}
```

`Window.Hosted` gives `bgame.Clipboard` and `bgame.ScreenReader`, too. `Driver` is `WindowDriver`, `InputEvents`, `Win32Platform` and `VkPlatform`; `Time` is `Clock`, and `Program` is `ProgramFolder`, which needs only `Win`. `MessageBox` is `Notice`, and needs only `Box`. `Win` and `Ticks` are the calls to Windows, which only the program may give.

A game that downloads the package also allows its three callbacks, the starts of the threads for sound, for the microphone and for pads: `Dep { …, allow_ffi: true, allow_callbacks: ["bgame_wasapi_mic_thread", "bgame_wasapi_thread", "bgame_win_pads_thread"] }`. `blood pkg add` prints the line. A program in this workspace, such as those in `examples/`, needs none, and Blood refuses the line there.

| File | What |
|---|---|
| `window.c`, `vulkan.c`, `clock.c`, `say.c` | one function for each call, and what only C can be: the window's procedure and its thread, and the object for screen readers |
| `native.blood` | the same calls as Blood sees them |
| `read.blood`, `keys.blood`, `text.blood` | messages to events. Pure, so tested without a window |
| `desk.blood`, `layers.blood` | what is asked of Windows and when, and the layer |
| `screens.blood` | the screens, and what each can show |
| `pads.blood` | the thread for gamepads, and the ring to `poll` |
| `board.blood`, `say.blood` | the clipboard and sentences for a screen reader, with the threads that wait for other programs |
| `clock.blood` | `Time` |
| `notice.blood`, `terminal.blood` | `MessageBox`, and `join_terminal` |
| `folder.blood` | `Program`: `GetModuleFileNameW`. The prefix `\\?\` is left out where the path is short enough, because `std.path.join` writes `/`, which Windows doesn't take behind it. For longer ones use `std.path.join_in` |

`pkg/windows/src/thread/` holds the places for a game's threads, for the loop (below) and for sound (`windows-audio.md`).

`examples/window` writes everything that happens as text: `blood build window.main -o build/window.exe`.

## Three threads

Windows keeps the thread of a window for itself while somebody drags it. So each window has a thread that does nothing but its messages, and a second one asks for the pads. Both put what they find into a ring without a lock.

- **`poll` calls nothing of Windows.** It empties the rings when it has no event left. Most calls to the window system take a lock that all programs share, and a program that holds it and loses its turn keeps everyone waiting, whatever their priority. Two exceptions post a message: after messages were lost, and for a capture that began while word of a lost focus was on its way. A third starts a thread, in the frame after `ScreenReader.say`.
- What needs an answer from Windows is asked by the window's thread, in `window.c`: where a key without a place lies, which Shift is up, whether the cursor is still in the middle, whether the window covers its screen.
- Opening, titles, modes and capture do wait for the window's thread, for the time of a message.
- **When the ring is full,** messages are counted, not kept. Then the program hears `FocusLost` and `AllReleased`, and the window's thread is asked how all is now (`LOOK`): `FocusGained` follows if it has that. So a capture ends, too. A click on the close button may be lost that way.
- 4096 input events wait for `InputEvents.next` at most. A program that takes none finds an `AllReleased`, the pads that came and went, and what came after.
- The procedure does by itself what can't wait: the size after a change of scale, keeping to the whole screen, the capture of the mouse while a button is down, the hidden cursor, and giving the cursor back when the focus goes. The last also works while the game hangs.
- **Windows delivers what is sent before what is posted.** So each capture has a number: a `LET_GO` that was posted for one can't end the next.
- `capture_cursor` is refused while an event still waits that says the focus went, so that `Window.Hosted` and Windows agree.

### How long a call takes

Each call by itself, from a thread of a program at high priority that wakes 60 times a second, on Windows 11 with 32 threads of processor. 1500 times, those with a star 25 to 250 times. "Busy": more programs that only count than there are threads. In microseconds:

| | half of them | 99 of 100 | worst | busy: 99 of 100 | busy: worst |
|---|---|---|---|---|---|
| emptying the ring | 0.6 | 1.5 | 5.5 | 0.2 | 0.6 |
| `GetAsyncKeyState`, two | 12 | 134 | 410 | 147 | **19 010** |
| `PostMessage` | 22 | 70 | 241 | 63 | **13 501** |
| `GetSystemMetrics`, four | 4.5 | 10 | 46 | 2.4 | 6 |
| `RegisterRawInputDevices` on and off* | 107 | 326 | 1845 | 615 | 1593 |
| `XInputGetState`, one empty place* | 110 | 252 | **7631** | 117 | 130 |
| the same, four* | 184 | **7744** | **13 385** | 238 | 243 |
| counting for 100 us | 100 | 100 | 255 | 100 | 261 |

The last line says that the thread itself had its turn. `poll` used to post four messages a second to look for pads, and asked for the keys in every frame in which a Shift was held.

The slowest `poll` of `examples/window` at high priority, in runs of 540 frames. "Busy" here is 48 threads, a quarter of which make and destroy windows:

| | calls in `poll` | none, as it is |
|---|---|---|
| alone, 2 and 8 runs | 58 to 67 us | 8 to 32 us |
| busy, 3 and 12 runs | 1098 to 1448 us | 5 to 36 us |

A thread that has no turn is late with everything, so `poll` can still end late when the whole program does.

## Screens and modes

`Window.set_mode` is `change_mode` in `desk.blood`, `Window.screens` is `screens.blood`.

- **`Fullscreen` changes the screen's mode with `CDS_FULLSCREEN`,** the same for every graphics API: the window lies over the screen without a frame, and no API is told. Nothing is written to the registry, and Windows takes the mode back when the program dies, also when it's killed.
- **The window's thread takes the screen and gives it back** (`see` in `window.c`), so a game that hangs still gives it back. Without the focus the window is minimized, for it would lie over a desktop of another size. `WM_SETFOCUS` and `WM_KILLFOCUS` only post `SEE`, because Windows is in the middle of moving the focus then.
- **Before anything changes** the screen, the mode and the size are looked at. Then the screen changes, then the window: when Windows refuses the mode, nothing else has happened. The mode has to be in the screen's list, for Windows also takes some that aren't.
- `WM_DISPLAYCHANGE` brings `ScreensChanged`. If the chosen screen is gone or shows something else than the program wanted, the thread says `LOST`, and that becomes `ModeChanged` with `Borderless`.
- `ModeChanged` also says that something else made the window cover its screen without a frame, or gave it one. The thread looks after each change of place, size or style. After `set_mode` a `MARK` goes through the ring: what lies before it is about the program's own change, and it carries how the window is by then. When somebody else began it, `Windowed` puts it into the middle at the size it was opened with.
- **Back with a frame** the window has its place again (`WINDOWPLACEMENT`). It's set twice when a screen with another scale changed the size on the way, and moved to the middle of a screen when its title is on none.
- A screen's id is made of the path of its socket and make (`EDD_GET_DEVICE_INTERFACE_NAME`), because names such as `\\.\DISPLAY1` may change with the next start. Its name comes from `QueryDisplayConfig`. Rates are whole hertz, as Windows gives them: 59 is mostly 59.94.
- **Tests change no real screen:** after `Win.rehearse` the thread only acts as if it had. Everything else is as it is.
- **`examples/modes`** goes through all modes with each graphics API and its own checks on. `modes list` changes nothing, `modes d3d12` covers each screen for a moment, `modes d3d12 take` really changes one, and `modes stay` keeps it for ten seconds, to switch away from it or kill it.

Measured with two screens of 2560 x 1440, one of them taken with 1280 x 720: `set_mode` takes 1.2 to 3.3 s, which is the screen's own time, and 10 ms where no mode changes. After a kill the screen was back in a second. After a change up to 1.2 s more may pass without a picture, while `present` waits for the screen: seen with Vulkan and D3D11 on NVIDIA, not each time.

D3D11 and D3D12 switch off DXGI's own Alt+Enter.

## Hidden

`Window.hide` is for the end of a program: the driver of a card may take seconds to let go of it while every core is busy, and the window has to outlive the backend. `WindowDesc.hidden` and `Window.show` are for its start.

- `hide` and `show` only write down what is wanted and set an event. A thread of Windows' own that waits for it (`RegisterWaitForSingleObject`) posts `TURN` to the window, whose thread then does what was wanted last. It has to be a message, for while somebody drags the window its thread takes nothing else.
- A game that starts hidden calls `show` when it has a picture and goes on drawing: D3D11, D3D12 and Vulkan show at once what was drawn while the window was hidden, OpenGL only the next picture, and is black until then. Tried on one card.

A window of 640 by 360 with D3D11 on the real screen, in milliseconds after `hide`: 10 times alone, and 94 times beside 48 programs that count, on 32 threads of processor. Alone it was watched from another program, and busy the window's own thread noted when `ShowWindow` was done.

| | `hide` came back | off the screen: middle, worst | the window closed: middle, worst |
|---|---|---|---|
| alone | 0.003 to 0.013 | 0.8, 1.8 | 20, 53 |
| busy | 0.004 to 0.017 | 1.9, 5.0 | about 1000, 11 423 |

Once, while the driver took 10 seconds, a program that watched from outside saw the window go only at the end of that. In the 94 rounds, two of which took 11 seconds, the window itself was done within 5 ms, so it may have been the watcher that waited. Nobody has shown which.

**OpenGL needs more.** NVIDIA's driver has a hook in the window's thread, which waits for a lock during `ShowWindow`. The thread that calls `wglMakeCurrent` at the end holds that lock until the last program is compiled. So `gl.Driver` first calls `Win32Platform.settle`, which has the window's thread do what `hide` asked for and waits for that, 1 s at most. With 31 programs that no driver had seen, hidden after 0.7 s in the middle of `create_pipelines`, on NVIDIA's driver:

| | off the screen | the window closed |
|---|---|---|
| without waiting, 7 times | 1.2 to 10.5 s | 7 to 10.5 s |
| **with it, 16 times** | 6 to 23 ms | 5.7 to 12.4 s |

With a limit of 200 ms it took 466 ms once in 10 times. D3D12 and Vulkan don't hold the window up, nor does D3D11: there it went at once, also when the driver was already ending.

Other ways to tell the window's thread, on a hidden desktop, in milliseconds:

| | came back: middle, worst | busy, off the screen: middle, worst |
|---|---|---|
| **an event that a thread waits for** | **0.004, 0.006** | **0.07, 2.8** |
| `PostMessage` from the game's thread | 0.01, 0.05 | 0.05, 1.6 |
| the same while others make windows without end | 0.22, 0.62 | 1.1, 2.0 |
| `QueueUserWorkItem` | 0.005, 0.01 | 14, 27 |

`PostMessage` waits for what other programs hold, up to 18 ms in an earlier run. With windows being made without end the first row is 0.004 and 0.006, and then 1.3 and 21.

## Cursor and clipboard

- **`set_cursor`** writes the shape down and sets the same event as `hide`. The window's thread changes the cursor at once if it lies over the inside of the window, and answers `WM_SETCURSOR` with the shape from then on, or with none while it is captured. Tried on the real screen: arrow, hand and text within 20 ms without the mouse moving, none while captured, and the last shape afterwards.
- **Each `Clipboard.put` or `get` starts a thread,** for Windows may wait without an end. `GetClipboardData` waits for a program that only promised its text (8 s for one that took 8 s), and `EmptyClipboard` 5 s for one that hangs. The thread tries to open the clipboard for 500 ms. After 1.5 s the program hears `Busy`, and until that thread is done, so does every further call: a second one could overtake it. A late `put` may still arrive.
- The thread starts in the same callback as the one for pads, and so does the one for a sentence, so that a game has none more to allow.
- A line ends with `\r\n` on the clipboard of Windows. Half a character makes it `NotText`.

200 calls in turn, in microseconds, in four runs, two of them beside 48 programs that count:

| | middle | 99 of 100 | worst |
|---|---|---|---|
| `put` and `get` themselves | 48 to 63 | 263 to 898 | 326 to 2088 |

The answer was there after 1.6 ms in the middle of three runs, asked for each millisecond, and after 38 ms in the fourth; 420 ms at worst.

## Screen readers

`ScreenReader.say` raises `UiaRaiseNotificationEvent` with `NotificationProcessing_MostRecent`.

- **The object in `say.c` has to be our own.** With the one that `UiaHostProviderFromHwnd` has for a window the call answers `S_OK`, and nobody hears it. `WM_GETOBJECT` needs no answer for this.
- The object is static and never freed, for a program that listens may hold on to it. When the window closes, `UiaDisconnectProvider` makes them let go, and what they still hold answers `UIA_E_ELEMENTNOTAVAILABLE`. That has a thread of its own, too, and doesn't happen when it gets no turn in time. A second window is heard all the same.
- **Each sentence has a thread,** one at a time, begun by `poll`. The call takes 0.25 to 3.7 ms with one program that listens. While it lasts, only the latest sentence is kept. `close` waits 0.1 s at most for that thread, and as long for the one that disconnects; a test has a thread that is stuck. What was said after the last `poll` isn't heard.
- `UiaClientsAreListening` said yes in every call here, also when no such program was started. So a thread per sentence is what it costs without a reader, too.

**Heard by a small program, never by a real reader.** `proof/hear.c` in `pkg/windows/` listens and writes what it hears; it can also keep the elements (`keep`) or never come back (`hang`). Tried with `examples/window --say` and with two windows after each other in one program: all three ways every window was heard, closed after 3 to 42 ms, and `poll` took 0.23 ms at worst.

## Without a console

A game links without one by a line in its own `package.blood`. A package it depends on can't say it, and its `main` stays as it is:

```blood
ffi: Ffi { windows: Link { ld_flags: ["-Wl,/SUBSYSTEM:WINDOWS"] } }
```

What `std.sys.Stdio` and a trap write then, tried from `cmd` and Windows PowerShell 5.1 in a console of their own:

| Started | Output | With `join_terminal()` first |
|---|---|---|
| from a terminal | lost: `write_out` fails with `IoError`, `eprintln` says nothing | on the terminal |
| into a file from `cmd`, or into a pipe | arrives | arrives there, and the other stream is on the terminal |
| into a file with `>` from PowerShell | lost, and the file is empty: use `\| Out-File` | the same |
| by a program without a console | lost | lost, and it returns false |

- **`bgame_windows.window.join_terminal()`** is one call at the start of `main` (`AttachConsole`, which would take the output away from a file that `cmd` had opened, so that is put back). No test covers it: it was tried with a program in each of these cases. In a program with a console it does nothing.
- **PowerShell doesn't wait for such a program,** and doesn't know its exit code, unless its output goes into a pipe. So its output may come after the next prompt.
- **`Notice`** says why a game can't start. The box plays Windows' sound for errors, and holds up the thread that shows it. It is drawn for the scale of the main screen: Windows makes a message box no more than "system aware", even for a thread that sees every screen in its own pixels, and would stretch it on a screen with another scale. Seen only at 100%. It has the look of old Windows, because the new one needs a manifest. A test shows one without the icon, which is silent, on a desktop that nobody sees. After the second box in a program, threads of Windows' text input stay on the desktop it was on.

## What Windows does and nobody expects

- **Print Screen** only says when it goes up. **Pause** and Num Lock share a number; only one is marked as extended.
- **AltGr** comes as left Control and right Alt with the same time. It's told as `AltRight` alone.
- **Two Shifts at once:** the first that goes up isn't told. So after one goes down the window's thread asks for both, every 10 ms while both are down.
- **A second button** makes `SetCapture` send `WM_CAPTURECHANGED` from the window to itself. That one is no loss.
- `SetWindowPlacement` takes the focus with `SW_SHOWNORMAL` and `SW_SHOWNOACTIVATE`, but not with `SW_SHOWNA`.
- A minimized window keeps no new size. A fullscreen one is fitted to its screen when it comes back.
- `ClipCursor` alone moves the cursor only when the mouse moves next.
- `MapVirtualKey` gives the arrows the places of the number pad.
- **A program that starts in the background doesn't get the focus,** so no `FocusGained` comes. Wait for it before `capture_cursor`.

## Pads

Through XInput, so four at most, and only pads that speak it. `pads.blood` has the thread that asks for them, because `XInputGetState` can take milliseconds where there is no pad. Those that are there are asked about 400 times a second, and one empty place every quarter of a second.

- **Windows starts the thread, and it is Blood from its first line on,** as with sound. It isn't a task, which would end with the scope that started it.
- **A change arrived 1.2 ms after it was made on average and 2.9 ms at worst,** and with all cores busy after 4 to 13 ms and 57 ms: 8 seconds each, twice, with a made-up pad below the Blood, in a program at normal priority. Nobody has tried a real one.
- The ring has room for 256 changes. When it's full, the thread tries again with what the pad says then.
- **A button that is already down when a pad comes, or when the focus does, counts from its next press.** What a pad said carries when it was last seen to be different, and the focus carries its time. So a press in the 2.5 ms after the focus came may not count either, or a longer time while the PC is busy.
- `pads_tests.blood` plays the person with pads (`Played`), on every system.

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

Each window of a test is on a desktop of its own (`CreateDesktop`), which nobody sees: `Unseen` in `window_tests.blood`. On the real one a window under the cursor gets `WM_MOUSEMOVE`, and may get the focus when another closes, so a test there fails now and then. No window of a test starts the thread for pads, for they belong to no desktop. A window opens on the desktop of the thread that asks for it.

The tests of the clipboard have a window station of their own (`station_begin` in `board_tests.blood`), with a clipboard of its own: what the person has copied is never touched. Every program of the same person that asks for one gets the same station, so these tests take turns.

One test needs the real desktop, because it holds the cursor. It runs only when the PC was left alone for a minute, and says so otherwise.
