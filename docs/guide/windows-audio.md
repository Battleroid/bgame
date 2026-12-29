# Sound and the microphone on Windows

`bgame_windows.audio.Driver` is a layer for `bgame.AudioDriver` through WASAPI. A program's `main` provides it:

```blood
provide { bgame_windows.audio.Wasapi, bgame_windows.audio.Driver, bgame.Audio.Hosted } { game() }
```

A game that downloads the package also allows its callbacks, as [windows.md](windows.md) says.

| File in `pkg/windows/src/audio/` | What |
|---|---|
| `driver.blood` | the layer, its report (`WasapiSound`), starting and ending the thread |
| `thread.blood` | the sound thread: `serve` plays on one device, `find_again` looks for the next one |
| `endpoint.blood` | `Endpoint`, the device as that thread sees it, and its layer on Windows. The start of the thread |
| `fault.blood` | which call failed, and what `Audio.message()` says |
| `wasapi.blood`, `wasapi.c` | one function for one call |
| `mic_driver.blood`, `mic_thread.blood`, `mic_endpoint.blood`, `mic_calls.blood`, `mic.c` | the same five for the microphone |
| `thread_tests.blood`, `mic_thread_tests.blood` | a device that comes, goes and fails by script, on every system |
| `driver_tests.blood` | Windows itself, with silence. Without a device they only see `NoDevice` |
| `mic_driver_tests.blood` | Windows itself, but they open no microphone, not even a virtual one |

## The sound thread

- **Windows starts it, and it is Blood from its first line on.** `std.tasks` can't: its tasks end with the scope that started them, and that would have to be the whole game. Blood code runs on a foreign thread as on its own, with `@budget` and its own count of allocations. So C has no loop and no decision in it.
- **Everything that belongs to COM is made, used and freed there,** between `Endpoint.enter` and `leave`. The game's thread enters COM only while it lists microphones.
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

- **`AudioFeed.delay` tells a game,** from what waits in the ring and what Windows says is before it. In the same measurement it said 49, 59 and 81 ms.
- About 40 ms of it are behind the ring (Windows says 43): 22 in the device's buffer, which is always kept full, and the rest in Windows. The device's own electronics come on top, and only a microphone could tell how much.
- **The ring is what a game can save.** It has to last from one picture to the next and a block of 10 ms: 1024 are 21 ms.
- **`IAudioClient3` wouldn't help here:** every device of the PC this was tried on gives 480 frames as its shortest block, the same as without it.
- **A new line starts with a buffer of silence** (`prime`). Some drivers swallow three blocks at once when they start, more than there is, and this keeps that hole out of the first sound.

**Gaps:** 8 seconds alone and 8 beside a busy thread for each of 32 cores, three times: the device never ran dry, and two fillings were never more than 11.5 ms apart. It has 22. The game's own thread has no such place: in one of the three loaded runs it was held up for 108 ms, and 194 ms of sound were missing because the ring was empty. The next section helps.

A virtual device of Steam's, without electronics behind it, still ran dry once in two of four starts.

## A thread of the game's own that feeds

A game that has to sound whole on a busy computer feeds from a task, and that task asks for the same place as the sound thread:

```blood
provide { …, bgame_windows.thread.Threads, bgame_windows.thread.Places, bgame.ThreadPlaces.Hosted } { game() }

priv fn feed_all(…) needs { bgame.ThreadPlaces, … } {          // runs in a `fork`
    let place = bgame.ThreadPlaces.take(.Sound)
    defer bgame.ThreadPlaces.leave(move place)
    if place.missing() is .Some(_) { … }                      // the place wasn't given: a larger ring
}
```

A task that looks at a ring of 1024 frames every 2 ms, with 7% load, beside a busy thread for 30 of 32 cores. 14 seconds each, in turn (`tone measure ID feed`):

| | Late by at most | Frames missed |
|---|---|---|
| without the place | 116 and 124 ms | 132,288 and 179,648 |
| with it | 1.2 and 0.7 ms | 0 and 0 |

Without the place it differs much from run to run: four more were 45 to 303 ms late and missed 5,312 to 96,704 frames. With it, four more stayed below 0.8 ms and missed none.

- **It is about the thread that calls.** `ThreadPlace` is `linear`, so forgetting to leave doesn't compile. It also holds a `std.Pinned`, so it goes to no other thread, neither through a `Channel` nor into a `fork` or out of one.
- **Do little and often there.** The thread goes before the game's other threads and nearly every other program. A task that waits for others inside it may run their work in the meantime, with the same place.
- A thread has one at a time, for sound or for the loop of a game (`windows.md`): a second `take` is `HasOne`, and leaving that one doesn't end the first.
- `Threads` is `shareable`, because each thread asks for itself. `Wasapi` isn't: only one thread at a time may open and close streams.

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

## The microphone

`bgame_windows.audio.Microphone` is a layer for `bgame.MicDriver`. It needs the sound driver beside it, to know which device the game plays through:

```blood
provide { bgame_windows.audio.Wasapi, bgame_windows.audio.Capture } {
    provide { bgame_windows.audio.Driver, bgame.Audio.Hosted, bgame_windows.audio.Microphone, bgame.Mic.Hosted } { game() }
}
```

- **A thread of its own,** built like the one for sound. It opens the microphone at `start` and lets go of it at `stop`: Windows then stops showing it as in use.
- **The game never waits for it.** What it wants is a number in the ring, the turn: each `start` and `stop` makes another one, and what the thread hears or says for an earlier turn goes nowhere. A thread that is closed while its microphone doesn't answer is set aside. The end of the layer waits for those, and `open` refuses while there are four.
- **`Mic.changes`** has a thread too, the lookout, from the first call to the end of the layer. When Windows reports any device, and every 10 seconds, it compares the list of microphones with the one before: who is there, their names, and which is the default for calls. Windows' notice of a new name isn't used, so that is found by the next look, after 10 seconds at most. It isn't in the multimedia class, for nothing hurries it. Both threads begin in `mic_thread`, so a game allows one callback for them.
- **The default one is Windows' default for calls,** which may be another than its default for recording.
- **Echo, noise and gain are Windows' work,** or the microphone's driver's. If the game wishes for any of them the stream is opened as one for calls (`AudioCategory_Communications`), and what may be switched is switched. `Mic.effects` tells what Windows says is on right now: `Missing` if this microphone doesn't have it, `Unknown` if Windows can't say, which it can from Windows 11 on.
- **The echo is that of the device the game plays through,** also after a change of it: `Speaker` in `thread.blood` hands its ID over, and `MicReport.own_echo` says whether Windows took it. Where it doesn't let one choose, it takes the default device.
- **During a call Windows turns other sound down,** if the person's settings say so. The game's own is left out of that with `SetDuckingPreference`. Nobody has seen the effect: the PC this was tried on is set to turn nothing down.
- **Loss is found by the time of the samples,** not by Windows' flag for it. A virtual microphone set the flag on the packet before the hole, and on others that had none. A step of less than 1.5 ms isn't taken for one.
- A bell may ring for nothing and then once for two packets, so an empty one isn't a failure.

**How late:** from the time that Windows gives the last sample of a piece of 10 ms until a task that looks every millisecond has the piece (`mic late ID`, `mic late ID busy`). What the microphone takes before that, no program knows. In milliseconds, two runs of 7.5 seconds each. With a USB microphone, on Windows 11 with 32 cores:

| | Half | 99 of 100 | Longest |
|---|---|---|---|
| task without a place | 1.1, 1.2 | 2.3, 3.0 | 3.5, 5.0 |
| with `ThreadPlaces.take(.Sound)` | 1.1, 1.2 | 2.3, 2.7 | 3.0, 3.7 |
| beside a busy thread for each core, without | 5.3, 1.0 | 33, 2.1 | 59, 25 |
| beside them, with it | 1.0, 1.0 | 1.8, 1.8 | 2.5, 1.9 |

The piece itself is 10 ms, so its first sample is 11 ms old by then. With Steam's virtual microphone:

| | Half | 99 of 100 | Longest |
|---|---|---|---|
| task without a place | 13, 20 | 77, 50 | 96, 72 |
| with `ThreadPlaces.take(.Sound)` | 11, 12 | 30, 22 | 31, 22 |
| beside a busy thread for each of 32 cores, without | 23, 12 | 53, 23 | 64, 35 |
| beside them, with it | 11, 11 | 22, 22 | 32, 32 |

That one hands over up to three blocks at once and loses 1 to 25% of what it hears, also for a program that does nothing else.

**What else the USB microphone showed:**

- **From `start` until it hears take 50 to 90 ms,** and with echo, noise or gain wished for, Windows then gives 40 ms of plain zeros. A game where one holds a key to talk loses the first word unless it listens before.
- **Samples may be missing at the start.** 4 of 22 runs lacked 164 to 547. The only one looked at more closely had a hole of 11 ms straight after its first block, and nothing was lost after that.
- **Windows' times of the blocks** vary by 0.6 ms, well below the 1.5 that count as a loss.
- **Of quiet tones from the loudspeaker nothing is left in a call** (`mic echo ID default`). In two runs they came in at -71 to -76 dB as they are, and not at all with `echo`, from the first tone on. That may be the work of the noise removal as well: this microphone has `echo`, `noise` and `gain` all on as soon as one of them is wished for, so they can't be tried one by one. In a third run even as they are only 4 of 17 stood out. Not tried: speech from the loudspeaker, loud sound, and a person who speaks at the same time.
- **A wish isn't an order.** Wishing for `noise` or `echo` alone turned on all three, and `noise` stayed on when nothing was wished for. Windows reported no failure, and `Mic.effects` is where a game sees it.
- In those two runs a tone reached the microphone 41 to 43 ms after the time that `AudioFeed.delay` gives, in half of the cases: what loudspeaker, air and microphone take, and neither side of Windows knows of.

How long a game is held up by each call, twenty times with Steam's virtual microphone (`mic calls ID`), in milliseconds:

| | Half | Longest |
|---|---|---|
| `Mic.open` | 0.11 | 0.17 |
| `Mic.start`, `stop`, `close` | under 0.01 | 0.01 |
| from `start` until it hears, which nobody waits for | 8 | 23 |
| `Audio.open`, which waits for the device | 20 | 28 |
| `Audio.close`, which waits for the thread | 3 | 7 |

## Trying it

`blood build tone.main -o build/tone.exe`, then `tone` for two seconds of a quiet tone and `tone x` for the other commands. Recordings hear every program that plays on that device, so measure on one that nobody uses. `tone devices` shows the IDs.

`blood build mic.main -o build/mic.exe`, then `mic` says what there is. `devices` and `changes` open no microphone, everything else names the one it opens. `mic echo MIC SPEAKER` plays quiet tones in a room and says how much of them is left. `mic round MIC SPEAKER` sends clicks through a cable, or a virtual pair. Nothing that is heard is written anywhere.
