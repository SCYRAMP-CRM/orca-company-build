---
name: orca-emulator
description: >-
  Drive an iOS Simulator in Orca's emulator pane through authorized MCP. Use
  for taps, gestures, text, buttons, rotation and accessibility evidence.
  Use the Android emulator skill for Android.
license: Apache-2.0
---

# Orca Emulator (iOS)

Use `emulator_availability`, `emulator_list_devices`,
`emulator_list_sessions`, `emulator_attach` and `emulator_snapshot` to select
and inspect an attached device. `emulator_tap`, `emulator_gesture`,
`emulator_type`, `emulator_button` and `emulator_rotate` provide the current
input actions. Use only an authorized Orca emulator MCP tool for Orca's device pane and
attached session. Check that the tool exposes the requested device operation
and its target. If it is absent, report the specific operation that is
blocked. The execution host runs the device, including when the workspace
uses a remote host.

Enable Mobile Emulator in Settings through the owner. A disabled feature
returns `emulator_disabled`. List devices to find the platform and exact
device ID and list sessions to find the scope. Attach the intended device or
open its emulator pane to make it active in that workspace. An unqualified
action targets the active device. On `emulator_no_active`, select the
device before acting. Pass the exact full workspace ID and device ID when
overriding the active selection. All-workspace scope is for listing only.
Avoid switching focus unless requested.

Use normalized 0..1 coordinates with a top-left origin. Tap the center of an
accessibility frame. A single tap uses the dedicated tap operation. A swipe
or path uses two to 64 touch points, starting with `begin`, then optional
`move` points, then `end`. Each point has a `type`, `x` and `y`. The
host paces the path. The current MCP catalog has no helper-stop or device
shutdown tool; do not substitute a raw process or device command.

The simulator host must be a Mac with Xcode Command Line Tools. Attach can
boot a simulator. Build and install the test app first using Xcode tools.
Missing SDK or simulator support is a host error.

Read the accessibility tree before choosing coordinates. The tree has up
to 500 nodes, with normalized frames. Input requires an active session.
For an edge gesture, the values are 0 (none), 1 (left), 2 (top), 3 (bottom)
and 4 (right). Choose `home` or `side_button` for hardware input when
available. Rotation persists for subsequent gestures. Android-specific
install, launch, permissions and logcat operations cannot act on iOS.

US keyboard text on the US hardware layout is entered as keys. Other text
uses and replaces the simulator clipboard. Trailing newlines press Enter.
While the pane has focus Orca sets the simulator's hardware layout from
the Mac and restores it when the helper stops. The pane and agent session
share the helper and stream, so closing the pane can stop the stream.

The current MCP catalog also has no one-shot emulator screenshot tool. The
simulator uses private iOS Simulator APIs, and Xcode updates can
change behavior. Device Hub can block touches and typing with
`emulator_input_blocked`. Closing Device Hub shuts down the simulator.
Coordinate with the owner before closing it or restarting simulator
services, since that closes running apps. Then reattach the intended
device. Simulator passthrough, rotation, hardware input and helper
management each require the corresponding authorized tool.
