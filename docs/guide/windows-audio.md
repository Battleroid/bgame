# Sound on Windows

`bgame_windows.audio.Driver` is a layer for `bgame.AudioDriver` through WASAPI. A program's `main` provides it:

```blood
provide { bgame_windows.audio.Wasapi, bgame_windows.audio.Driver, bgame.Audio.Hosted } { game() }
```

A game that downloads the package also allows its one callback: `Dep { …, allow_ffi: true, allow_callbacks: ["bgame_wasapi_thread"] }`. `blood pkg add` prints the line.

| File in `pkg/windows/src/audio/` | What |
|---|---|
| `driver.blood` | the layer, its report (`WasapiSound`), starting and ending the thread |
| `thread.blood` | the sound thread: `serve` plays on one device, `find_again` looks for the next one |
| `endpoint.blood` | `Endpoint`, the device as that thread sees it, and its layer on Windows. The start of the thread |
| `places.blood` | `SoundPlaces`: the place of a sound thread for a game's own |
| `fault.blood` | which call failed, and what `Audio.message()` says |
| `wasapi.blood`, `wasapi.c` | one function for one call |
| `thread_tests.blood` | a device that comes, goes and fails by script, on every system |
| `driver_tests.blood` | Windows itself, with silence. Without a device they only see `NoDevice` |

## The sound thread

- **Windows starts it, and it is Blood from its first line on.** `std.tasks` can't: its tasks end with the scope that started them, and that would have to be the whole game. Blood code runs on a foreign thread as on its own, with `@budget` and its own count of allocations. So C has no loop and no decision in it.
- **Everything that belongs to COM is made, used and freed there,** between `Endpoint.enter` and `leave`. The game's thread never enters COM.
- **It gets the tap in a box and owns it** until it ends. `close` waits for the thread, so nothing reads the tap after that.
- **Between it and the game there are only atomics and events.** `start` and `pause` say what is wanted and come back at once. If the device goes at that moment, `state` says `Lost`.
- **From one block to the next it takes no lock and allocates nothing:** a test with `@budget(max_heap_allocs: 0)` around `serve`, and `SoundReport.allocs` for the real thread. Both count what Blood allocates. Windows itself allocates when a device is opened, when nothing plays, and when the thread asks for the default device after a change.
- It is in the multimedia class "Pro Audio". If Windows refuses that it plays anyway; `SoundReport.first` is false and `message` says so.

## Devices

- **Default device:** `IMMNotificationClient` rings an event, and the thread compares the default device with its own. That takes about 1.2 ms, and at least 12 are in the buffer: asked for a chosen device 20 times a second for 8 seconds, also beside 32 busy threads, the device never ran dry. A microphone that is plugged in rings too. If Windows can't answer, the device that plays goes on and the thread asks again after 500 ms. The C object only rings; Windows holds a bare pointer to it from registering to unregistering and never counts or asks (tried on Windows 11 26100).
- **Gone, with no other:** `Lost`. The ring stays as it is. The thread looks again when Windows reports a change, and every 500 ms by itself, because nothing is reported when the sound service comes back.
- **None at `open`:** `NoDevice`.
- **Opens but doesn't play:** tried again at once, and after that every 500 ms. `state` says `Lost` until it has started.
- `WasapiSound.choose(id)` plays on a certain device, the same way as a change of the default one. With an ID that Windows doesn't know an open stream stays where it is and a new one fails with `NoDevice`; one of a device that is unplugged is `Lost` until it is back.

## Delay

From `AudioFeed.write` until the sound is on its way to the device, measured with clicks and a recording of the device (`tone measure ID delay`), on HDMI and Windows 11:

| Ring (`AudioDesc.room`) | Delay |
|---|---|
| 512 | 52 ms |
| 1024 | 61 ms |
| 2048, the default | 81 ms |

- About 40 ms of it are behind the ring (Windows says 43): 22 in the device's buffer, which is always kept full, and the rest in Windows. The device's own electronics come on top, and only a microphone could tell how much.
- **The ring is what a game can save.** It has to last from one picture to the next and a block of 10 ms: 1024 are 21 ms.
- **`IAudioClient3` wouldn't help here:** every device of the PC this was tried on gives 480 frames as its shortest block, the same as without it.
- **A new line starts with a buffer of silence** (`prime`). Some drivers swallow three blocks at once when they start, more than there is, and this keeps that hole out of the first sound.

**Gaps:** 8 seconds alone and 8 beside a busy thread for each of 32 cores, three times: the device never ran dry, and two fillings were never more than 11.5 ms apart. It has 22. The game's own thread has no such place: in one of the three loaded runs it was held up for 108 ms, and 194 ms of sound were missing because the ring was empty. The next section helps.

A virtual device of Steam's, without electronics behind it, still ran dry once in two of four starts.

## A thread of the game's own that feeds

A game that has to sound whole on a busy computer feeds from a task, and that task asks for the same place as the sound thread:

```blood
provide { …, bgame_windows.audio.Avrt, bgame_windows.audio.SoundPlaces, bgame.AudioPlaces.Hosted } { game() }

priv fn feed_all(…) needs { bgame.AudioPlaces, … } {          // runs in a `fork`
    let place = bgame.AudioPlaces.take()
    defer bgame.AudioPlaces.leave(move place)
    if place.missing() is .Some(_) { … }                      // the place wasn't given: a larger ring
}
```

A task that looks at a ring of 1024 frames every 2 ms, with 7% load, beside a busy thread for 30 of 32 cores. 14 seconds each, in turn (`tone measure ID feed`):

| | Late by at most | Frames missed |
|---|---|---|
| without the place | 116 and 124 ms | 132,288 and 179,648 |
| with it | 1.2 and 0.7 ms | 0 and 0 |

Without the place it differs much from run to run: four more were 45 to 303 ms late and missed 5,312 to 96,704 frames. With it, four more stayed below 0.8 ms and missed none.

- **It is about the thread that calls.** `AudioPlace` is `linear`, so forgetting to leave doesn't compile. It also holds a `std.Pinned`, so it goes to no other thread, neither through a `Channel` nor into a `fork` or out of one.
- **Do little and often there.** The thread goes before the game's other threads and nearly every other program. A task that waits for others inside it may run their work in the meantime, with the same place.
- A thread has one at a time: a second `take` is `Refused`, and leaving that one doesn't end the first.
- `Avrt` is a service of its own because it is `shareable`, which `Wasapi` isn't: only one thread at a time may open and close streams.

## Other rates and channels

Windows converts (`AUTOCONVERTPCM`, `SRC_DEFAULT_QUALITY`). A sine at -20 dB, recorded on a device at 48 kHz:

| Stream | Level | Everything that isn't the sine |
|---|---|---|
| 48 kHz, not converted | 0.0 dB | -153 dB |
| 44.1 kHz, at 1, 10 and 18 kHz | 0.0 dB | -119, -117, -105 dB |
| 22.05 kHz, at 1 and 10 kHz | 0.0, -0.3 dB | -117, -106 dB |
| 8 kHz, at 1 kHz | 0.0 dB | -115 dB |
| 96 and 192 kHz | 0.0 dB | -142 dB |

30 kHz in a stream of 96 kHz, too high for the device, come back as 18 kHz at -107 dB. 16-bit sound has -98 dB, so this can't be heard, and we have no resampler of our own.

- **Channels** are in Windows' order: left, right, center, bass, then behind and beside. A single one comes out of both sides at full level.
- **More than two on stereo speakers are turned down** so that all together can't clip: left and right by 11 dB from 5.1, by 14 dB from 7.1. A game that mixes for stereo anyway should ask for two.

## Trying it

`blood build tone.main -o build/tone.exe`, then `tone` for two seconds of a quiet tone and `tone x` for the other commands. Recordings hear every program that plays on that device, so measure on one that nobody uses. `tone devices` shows the IDs.
