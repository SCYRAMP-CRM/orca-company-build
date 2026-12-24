---
name: orca-emulator-android
description: >-
  Drive an Android emulator or connected device in Orca's emulator pane with
  authorized MCP tools. Use for gestures, buttons, app install and launch,
  permissions, accessibility and logcat. Build the APK with Gradle first.
license: Apache-2.0
---

# Orca Emulator (Android)

Use `emulator_availability`, `emulator_list_devices`,
`emulator_list_sessions`, `emulator_attach` and `emulator_snapshot` to select
and inspect an attached device. `emulator_tap`, `emulator_gesture`,
`emulator_type`, `emulator_button` and `emulator_rotate` provide input.
`emulator_launch_app`, `emulator_set_permission` and `emulator_logcat`
provide app launch, one-permission grant or revoke and bounded logs. Use only
an authorized Orca emulator MCP tool for Orca's device pane and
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

The runtime host needs the Android SDK or standalone adb, and the emulator
package for AVDs. The SDK can use ANDROID_HOME, ANDROID_SDK_ROOT, or its
platform-default path. USB devices need debugging enabled. Attach can
boot an AVD by its name. For a booted AVD or connected phone, select the
exact adb serial. Without the emulator package only running devices are
listed. Camera and sensor injection require a separately supported tool.

Read the parsed UI Automator tree before targeting a node. With a stream,
a gesture follows every point. With the adb input fallback, it swipes
from first to last. Both are single-touch. US keyboard input uses keys.
Other text uses and replaces the device clipboard. Focus Chrome or WebView
fields with a recent tap before non-ASCII insertion. Without the stream,
text input is limited to one US-ASCII line. Trailing newlines send Enter
on the stream.

Buttons include `home`, `back`, `recents`, `power`, `volume_up`
and `volume_down`. Rotation sets user rotation and disables auto-rotate.
APK installation needs a separate authorized tool; the current MCP catalog
does not stage or install an APK. `emulator_launch_app` names the package
and optional activity, defaulting to the launcher activity.
`emulator_set_permission` needs the exact app package and one runtime
permission. Reset of all grants is unavailable through this tool.
`emulator_logcat` reads a bounded number of recent lines. Raw device-shell
and one-shot emulator screenshots also need separate authorized tools.
Keep available actions on the exact selected device.
