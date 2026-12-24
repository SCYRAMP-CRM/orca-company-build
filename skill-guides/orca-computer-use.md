---
name: orca-computer-use
description: >-
  Control a local native app or external browser window through authorized
  desktop MCP tools when programmatic access is insufficient. Prefer
  background input where the platform allows. Use the Orca tools guide for
  Orca's embedded browser.
---

# Orca Computer Use

Use `desktop_capabilities`, `desktop_list_apps`, `desktop_list_windows`,
`desktop_snapshot` and `desktop_screenshot` to inspect an authorized target.
Use `desktop_launch_app`, `desktop_click` or `desktop_set_value` for the
corresponding action when the host supports background delivery. Other
keyboard, coordinate, scroll, drag and wait operations require a separately
registered tool. Check capabilities and permissions. If no tool supports the required target or action,
report the gap. Read only what the task requires. Submitting forms,
sending, deleting, purchasing, account changes or exposing secrets need
explicit authorization for that action.

## Select and inspect

List apps. Prefer a bundle ID. Use a unique name or a PID when necessary.
List windows when the destination is ambiguous. Carry the window ID
through subsequent reads and actions or use its index when there is no ID.
On Windows the app listing may expose only its main window, so wait for a
dialog by a unique text cue. macOS accessory apps may appear only when
they have a window.

Use the latest accessibility tree and its actual indices, which can be
sparse. A count cannot establish an element index. Each UI-changing
action can stale indices. If the tool returns a tree diff, retain
unchanged indices from the prior tree, update changed lines and remove
deleted ranges. Read a returned full tree as a replacement. Use a
case-insensitive text query or capped output for a large tree. On
truncation, inspect the subtree under the nearest visible parent and
read it again after an action that changes the full-window state.

Use a bounded wait for a unique matching element, enabled control or
window title. Waiting only observes and can return updated indices.
After a timeout, inspect a fresh tree and adjust the selector if needed.

## Act and verify

Prefer semantic click, set-value, insertion at an element, or a named
secondary action advertised by the element. Use fresh screenshot
coordinates in the target window when necessary. Use a single modifier
chord for a modifier click and a key press for navigation. Avoid a
separate modifier-down and modifier-up. Before typing without a specific
element, verify that the intended field is focused. For scroll or drag,
recheck the screenshot and scroll position after each movement.

Read back the effect before claiming success. Missing verification,
synthetic input, accessibility actions without assertions, suspected
no-ops and text mismatches are unverified. If a click reports a
suspected no-op, check whether the effect appeared elsewhere. Where
appropriate, retry once with fresh coordinates. Check text
mismatches before retrying insertion to avoid duplication. If a scroll
moves in the wrong direction, inspect actual before/after positions
before acting again. If setting a value is rejected, inspect the
field before choosing a supported text-insertion action. Request the
specific Accessibility or Screen Recording permission through the
owner-facing settings if required. A missing screenshot or empty tree
can also mean the window is hidden or minimized.

Prefer the accessibility tree when pixels are unnecessary. Use the
capture result's image or returned file when pixels matter. Keep
screenshots limited to the requested app and window. An unsupported
or failed screenshot is not proof of what is visible.

## Background and foreground

Use background-only operations by default. Check the returned delivery
mode. Foreground, restore, and app activation can take over the user's
screen, keyboard or pointer. Ask first when a foreground operation is
needed and identify the action. Do not infer permission from a recovery
hint. A blocked system shortcut can affect the whole session. Use the
requested app action, and enable the exact shortcut only when the user
asked for it.

- On macOS, semantic element actions can work for minimized, hidden or
  offscreen windows, but coordinate actions, keys and pastes may require a
  displayed window. Hidden windows may have no screenshot. An unread
  window on another Space may need the user to show it once. For a popup,
  combo box or select, use semantic value selection. Background actions
  that would open a native menu or dialog can be refused.
- On Linux, semantic actions and scroll bars may work in the background.
  Pointer input, menu or dialog triggers and most key input can be
  refused while unfocused. Wayland can refuse synthetic pointer or key
  input even after activation.
- On Windows, prefer UI Automation via element click, value, insert,
  scroll and exposed secondary actions. Raw coordinate clicks, drags
  and key input generally need foreground. Check delivery because
  some controls can bring their own window forward.

Start an app only via a tool that can request the appropriate
background mode. macOS and Windows apps can still focus themselves, so
check the launch receipt. For a platform or app that cannot launch in
the background, get approval before taking foreground.
