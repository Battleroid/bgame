# Windows: window, input, clock

`bgame_windows.window`, in `pkg/windows/src/window/`, for Windows 10 1803 and newer.

```blood
provide { bgame_windows.window.Win, bgame_windows.window.Ticks } {
    provide { bgame_windows.window.Driver, bgame_windows.window.Time, bgame.Window.Hosted } { game() }
}
```

`Driver` is `WindowDriver`, `InputEvents`, `Win32Platform` and `VkPlatform`; `Time` is `Clock`. `Win` and `Ticks` are the calls to Windows, which only the program may give.
