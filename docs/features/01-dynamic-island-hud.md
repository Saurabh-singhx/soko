# Feature Research & Engineering: Dynamic Island HUD & Mascot

> **Feature Goal**: Provide a top-center floating heads-up display (HUD) on Windows and Linux desktops inspired by iOS Dynamic Island. The HUD features an animated reactive character mascot, smooth spring physics morphing between compact and expanded states, always-on-top positioning, and seamless mouse click-through behavior when not hovered.

---

## 1. Technical Requirements & User Stories

1. **Top-Center Floating Placement**: The island rests at the very top-center of the primary monitor (`top: 0`, centered along the X axis).
2. **Reactive Mascot Avatar**: A circular mascot capable of conveying emotions (idle breathing, happy, processing, alert, error) reacting in real time to phone events.
3. **Fluid Layout Expansion**:
   - **Compact Mode**: (Width: ~180px, Height: ~36px) Shows the mascot, connection dot, and miniature battery or status glyph.
   - **Notification Mode**: (Width: ~380px, Height: ~84px) Expands downward and outward with sender name, message body, app icon, and dismiss/action buttons.
   - **CLI Mode**: (Width: ~420px, Height: ~120px) Shows the active command (e.g., `agy status`), animated terminal spinner, and live stdout tail.
   - **Transfer Mode**: (Width: ~340px, Height: ~76px) Shows filename, transfer rate, progress bar, and completion checkmark.
   - **Now playing** shows the track, player, available transport controls and speaker mute during playback. Pause, stop or closing the player returns the island to its normal activity. Open **Quick settings** to resume a paused session.
4. **Click-Through Transparency**: Transparent margins around the compact pill must **not block mouse clicks** directed at native browser tabs or window titlebars directly behind them.
5. **Cross-Platform Compatibility**: Must run natively on Windows 10/11 and Linux (both X11 and Wayland compositors).

---

## 2. Research & Exploration History

### Attempt 1: Single Electron Window (Failed & Abandoned)
- **Concept**: Use an Electron window with `transparent: true` and `alwaysOnTop: true`.
- **Why it Failed**:
  - Memory consumption: Electron consumed ~150–220 MB RAM at idle just to render a tiny pill.
  - Transparent hit-testing was buggy: `win.setIgnoreMouseEvents(true, { forward: true })` on Linux X11 caused severe cursor flicker and missed drag-and-drop events over underlying applications.
  - On Linux Wayland, Electron's transparency created black border artifacts.

### Attempt 2: Full-Width Transparent Strip (Failed)
- **Concept**: Make a window covering the full display width (`width: 1920`, `height: 200`) at the top of the screen and render CSS elements in the middle.
- **Why it Failed**:
  - Even with CSS `pointer-events: none` on the transparent backdrop, the operating system window manager still assigned cursor focus to the invisible window, preventing users from clicking browser tabs, window minimize/maximize buttons, or title bars.

### Attempt 3: Tauri Native Window Sizing (Explored)
- **Concept**: Use Tauri v2 with native Rust window control to resize actual OS window boundaries (`window.set_size()`) and positions in lockstep with UI animation.
- **Why it was Pivoted**:
  - While lightweight, Rust cross-compilation for varied Linux desktop compositors (GNOME Wayland, KDE KWin, XFCE) introduced complex window positioning quirks and inconsistent transparent window input pass-through on non-wlroots environments.

### Attempt 4: Dynamic IPC Bounds Tracking & Debounced Feedback Loop (Production Architecture)
- **Concept**: Use Electron + React 18 with explicit IPC window bounds tracking (`win.setBounds({ x, y, width, height })`), coupled with a 60ms `ResizeObserver` debounce and React 18 `startTransition` rendering.
- **Why it Succeeded**:
  - **Quick Settings** releases the space below the island when the panel finishes closing. See the [regression check](#quick-settings-close-animation-and-blocked-clicks).
  - **Feedback-Loop Elimination**: DOM resizing observed by `ResizeObserver` is debounced by 60ms, permanently breaking the recursive feedback loop (`ResizeObserver` ➔ `setState` ➔ `win.setBounds` ➔ `ResizeObserver`).
  - **Micro-Stutter Free Compositing**: Framer Motion `popLayout` transitions combined with CSS `willChange: 'transform, opacity, width, height'` and `backfaceVisibility: 'hidden'` eliminate rendering judder during rapid telemetry updates.
  - **Clean Termination & Single-Instance Safety**: Implemented `forceQuitApp()` to gracefully kill child bridge processes, clean up system tray icons, tear down window instances, and release single-instance mutex locks on `SIGINT`/`SIGTERM` or in-app Quit.
  - **Linux Ubuntu 24.04+ Compatibility**: Added automatic detection for unprivileged user namespaces in `run-desktop.sh`, injecting `--no-sandbox` if `chrome-sandbox` lacks root SUID.

### Quick Settings close animation and blocked clicks

**Bug report**

When I open or close Quick Settings, the island sometimes jumps sideways for a frame. The panel can also flash just before it disappears. My first click in the area it covered sometimes fails to reach the app underneath.

**Steps to reproduce**

1. Put a window with a clickable control directly below the compact island.
2. Click the island to open Soko Hub, then choose **Quick settings**. Watch the small line at the top of the island against a stationary point on the desktop.
3. Close the panel with **X**. As soon as it disappears, click the control underneath.
4. Repeat by clicking the island again, pressing **Escape**, and switching focus. Also close and reopen the panel quickly.

**Pass criteria**

The panel fades out once without flashing or squeezing its contents. The island stays centered. The first click below or beside the compact island reaches the underlying window. The island still responds to clicks, and reopening it during the animation leaves the new panel open. With reduced motion enabled, closing skips the animation.

**Cause and fix**

The desktop could display the old frame at the new window position while Electron resized the window. Switching between widths of 252 and 380 pixels shifted the old frame by 64 pixels at 100% scale. A test that only checked the center inside the window missed this jump.

On X11, XWayland and Windows, Soko keeps the native window in place while opening and closing the Hub. It changes the area that can draw and receive clicks with the animated content. When the panel exits, the clickable area contracts immediately. CSS keeps the panel transparent until it unmounts. On native Wayland or when window shaping fails, Soko uses ordinary window resizing and retries a missed resize once.

**Automated check**

On Linux with Xvfb, xauth and xdotool installed, run the following from the repository root. The test checks the screen position and native window geometry on a private virtual display. A second Electron window verifies where clicks land. The last case simulates an unsupported window shape and a dropped resize request.

```sh
npm run build:desktop
node tests/test_hub_close.cjs
SOKO_TEST_REDUCED=1 node tests/test_hub_close.cjs
```

---

## 3. Platform-Specific Window Implementations

### Windows (Win32 API)
Under Windows, the island window uses:
- `WS_EX_TOPMOST`: Ensures the island stays above full-screen browser sessions and games running in borderless windowed mode.
- `WS_EX_TOOLWINDOW`: Hides the island from the Alt-Tab task switcher.
- DWM (Desktop Window Manager) Blur behind window enabled via `dwmapi.dll` for smooth alpha blending.

### Linux (X11 & Wayland)
- **X11**:
  - Set `_NET_WM_STATE_ABOVE` and `_NET_WM_STATE_STAYS_ON_TOP`.
  - Set `_NET_WM_WINDOW_TYPE_DOCK` or `_NET_WM_WINDOW_TYPE_NOTIFICATION` to prevent window managers (i3, bspwm, GNOME) from tiling or altering the window.
- **Wayland**:
  - Wayland security architecture prevents standard clients from arbitrarily forcing themselves above other windows.
  - **Solution**: Support the `wlr-layer-shell` protocol for wlroots compositors (Sway, Hyprland) placing the window on the `Overlay` layer. For GNOME Wayland, fallback to desktop notification banners or a dedicated GNOME Shell extension hook.

---

## 4. Reactive Character Mascot State Machine

The character mascot uses a state machine modeled after vector animators (Rive / SVG Canvas):

```
       ┌────────────────────────┐
       │      STATE: IDLE       │
       │ (Blinking, Soft Float) │
       └───────────┬────────────┘
                   │
    ┌──────────────┼──────────────┬──────────────┐
    ▼              ▼              ▼              ▼
┌─────────┐  ┌───────────┐  ┌───────────┐  ┌───────────┐
│ SEARCH  │  │   ALERT   │  │  WORKING  │  │  SUCCESS  │
│ Looking │  │ Wide Eyes │  │ Goggles / │  │   Smile   │
│ Around  │  │   Bounce  │  │  Typing   │  │   Bounce  │
└─────────┘  └───────────┘  └───────────┘  └───────────┘
```

### The "Nova" Cyber-Critter Design Architecture
To make the bot original and visually engaging rather than a generic flat smiley:
1. **Aerodynamic Audio Ear-Fins (Antennae)**: Dual lateral ear-fins that perk up during alerts, tilt back when working on CLI agents, and droop when Bluetooth disconnects.
2. **Obsidian Glass Visor Dome**: Multi-layer vector rendering with curved specular light reflection sheen.
3. **Chromatic Blush Pads**: Glowing soft-focus cheek pads shifting across neon violet, cyber cyan, and emerald.
4. **Specular Catchlight Pupils**: Dual-layered glow pupils with secondary catchlight stars.

### Dynamic Mood Color Palette Matrix

| State Trigger | Core Glow & Fins | Rim Gradient | Eye Visuals | Associated System Event |
| :--- | :--- | :--- | :--- | :--- |
| **Idle / Relaxed** | Cyber Cyan (`#00F0FF`) | Neon Violet ➔ Cyan | Specular catchlight pupils | Device paired and idling |
| **Incoming Notif** | Sunset Coral (`#FF3366`) | Coral ➔ Gold | Wide glowing amber rings | Phone notification received |
| **CLI Running** | Electric Violet (`#8B5CF6`) | Violet ➔ Cyan | Terminal crosshairs & goggles | `antigravity-cli` / agent active |
| **Success / Saved** | Emerald (`#10B981`) | Emerald ➔ Aqua | Joyful sparkle crescent arcs | APK transfer / CLI exit 0 |
| **Error / Failed** | Crimson (`#EF4444`) | Crimson ➔ Maroon | Glitch red crosshairs | Process exit non-zero / checksum fail |
| **Searching** | Indigo (`#6366F1`) | Indigo ➔ Blue | Sideways radar gaze | Bluetooth discovery active |

---

## 5. Animation Physics & UI Stack

- **Physics Engine**: Framer Motion / Spring physics with Apple-matching curves:
  - `stiffness: 450`, `damping: 32`, `mass: 0.85`.
- **Layout Morphing**: Uses layout morphing (`layout` & `layoutId` properties) so dimensions resize organically without jarring frame jumps.
- **Color Aesthetics**: Deep obsidian core (`#0A0A0C`), multi-spectrum aurora gradients, and OLED deep black contrast.

> [!NOTE]
> The signature Dynamic Island and living mascot are engineered exclusively for the **Desktop HUD**. For an in-depth technical analysis on why mobile floating window overlays fail on Android & OnePlus OxygenOS, see [09-mobile-dynamic-island-fluid-cloud.md](09-mobile-dynamic-island-fluid-cloud.md).


### Linux playback checks

The bridge uses `busctl` on the desktop session bus to read and control MPRIS players. With `dbus-monitor` installed, state and track changes arrive as signals. A periodic refresh covers missed signals. Firefox needs media key handling enabled and the site must expose the corresponding actions. Without a media session, PipeWire or PulseAudio can still indicate running audio. In that case Soko offers speaker mute only.

1. Play a long track in Firefox. Verify the island shows Firefox and the current title. Check Next and Previous on a site with a playlist.
2. Pause in Firefox, then resume and pause on the island. Each pause should remove the waveform, music eyes and transport buttons immediately. Use **Quick settings** to resume. Close the tab and check that Resume disappears.
3. Start a second MPRIS player while Firefox is playing. Pause from the island. The newer player should pause and the island should switch back to Firefox. A stale button press must never reach the new player.
4. With reduced motion enabled, verify that the bars stay still during playback and disappear on pause. They illustrate playback state without sampling system audio.

Run `npm run test:audio` for the bridge checks and `xvfb-run -a node tests/test_island_renderer.cjs` for Electron. Repeat the renderer check with `SOKO_TEST_REDUCED=1`.
