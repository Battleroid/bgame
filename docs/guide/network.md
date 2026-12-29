# Network

`src/net/`: how a game's state and inputs become bytes, and how several machines play one game. Pure: bytes go in and come out, and whoever has a socket carries them.

| File | What |
|---|---|
| `bits.blood` | `Pen` and `Reader`: whole bits and exponential Golomb numbers |
| `step.blood` | `Step`, `Age`, `StateHash` |
| `page.blood` | the state as a row of whole numbers, told as what differs from an older row |
| `input.blood` | one player's input for one step in 16 words, `Seat` |
| `session.blood` | `Host`, `Joining`, `Guest` |
| `replay.blood` | `Recorder`, `Replay`, `Playback` |

## What may not change

- The bits of `Pen`, the page and the 16 input words are read and written by games that are out. `wire_tests.blood` has their exact bytes. Add cases, never change one.
- The packets of `session.blood` and replays have a version of their own (`WIRE_VERSION`, `REPLAY_VERSION`). Raise it with every change. Replays from before there was a version still load.

## Making a game playable together

1. Write one function over any `Walk` that names every number of the state, and `Playable` around it: `tell` and `hear` both call it. `session_tests.blood` has the smallest one, `Yard`.
2. What a walk names may not depend on the state: not how many numbers, not their order, not the `top` of a clock. The first walk fixes the layout, and a later one that differs traps. A pool of 64 with a flag in each, not a list that grows.
3. The game is deterministic: its only chance is an `Rng` that is in the walk.
4. Numbers cross in steps of 1/q. The host goes on with its own, finer ones, so a guest is a little off until the next row. Use whole numbers where that matters.

## How a session works

- **The host is right.** It keeps its last 64 rows and tells each guest the state against the newest row that guest said it has, or whole when that one is gone.
- **A guest is ahead.** With each new row it takes the state over and does the steps since then again, with what its player did. For the others it assumes that they go on as they were. At most 32 steps; then `step` says `Cut`.
- **Nothing is sent twice for being lost.** Every guest packet has all inputs since its newest row. An input that comes after its step is over is left out, and the next row corrects the guest.
- **Pace.** The host says how early the newest input came. The guest does two steps or none now and then, so that it stays 1 to 5 steps early.
- **Joining.** `host.join()` gives a seat; the carrier remembers which address has it. Until it is let in, a guest sends `Joining.tell`. A guest that crashed just starts as `Joining` again, in the same seat.
- **Leaving.** `Guest.tell_leave`, or `host.leave` when `host.silent` gets too large. A guest that hears nothing new for that long, or only gets `Elsewhere`, leaves and joins again.
- Values that move can't be changed inside an `Option`: keep `Joining` and `Guest` in a field each, or take them out with `match move` and put one back.

The carrier has to do: addresses, encryption, a checksum if the line has none, and splitting. A whole state can be larger than a datagram.

## Rules for whoever changes it

- Bytes from outside never trap, hang or take memory beyond their own size. Everything that reads them fails with a typed error, checks all of a packet before any of it counts, and has a test that `--fuzz` can drive.
- A number that a peer can send never goes into an addition or a multiplication before its range is known: `Step.of`, `Age.check`, `MOST_STEPS`.
- Host and guest allocate nothing after `new`: "a step of both ends…" in `session_tests.blood` holds it.
- `session_sim_tests.blood` plays whole stories on a bad line. After a change to the protocol, break it on purpose once and see that this test notices.

```sh
blood test src/net/session_tests.blood --fuzz 60s
blood bench -k bench_page src/net/page_tests.blood
```

## Numbers

Blood 0.0.26, Windows, one desktop PC, `blood bench`, medians. 4,000 numbers in 40 parts, a tenth of them changed.

| | before the rewrite | now |
|---|---|---|
| tell | 12.2 µs | 8.3 µs |
| hear | 13.8 µs | 6.2 µs |
| walk the state into a row | not measured | 7.1 µs |
| a step of a small host and guest with a packet each way | – | 0.9 µs |
