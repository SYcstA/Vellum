<div align="center">

<img src="./logo.svg" alt="Vellum" width="120">

# Vellum

### A Beautiful, Frameless, Glassmorphism Productivity Workspace.

[![Tauri](https://img.shields.io/badge/Tauri-2-FFC131?style=for-the-badge&logo=tauri&logoColor=white)](https://tauri.app/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Rust](https://img.shields.io/badge/Rust-1.0-000000?style=for-the-badge&logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![Zustand](https://img.shields.io/badge/Zustand-5-433E38?style=for-the-badge&logo=react&logoColor=white)](https://github.com/pmndrs/zustand)
[![Version](https://img.shields.io/badge/version-0.5.3-6366f1?style=for-the-badge)](https://github.com/SYcstA/Vellum/releases)

</div>

---

Vellum is a free desktop app for Windows that keeps your tasks, notes, calendar, focus timer and sound together. Your data stays on your PC; there is no account.

- **To-Do:** tasks with tags, deadlines, reminders and repeats, linked to your notes. In your own order or by deadline.
- **Notes:** rich text, search, and an archive for what is done.
- **Calendar:** what is due, done, late or overdue, day by day.
- **Focus:** a timer for sessions and breaks that can shrink to a small pill on top of other apps.
- **Sound:** 136 free songs to download, your own music, and 19 ambient sounds.
- **Floating mode:** every widget in a window of its own, or all of them in one Dashboard.

## Installation

**Windows 10/11, x64 · [Download the latest version](https://github.com/SYcstA/Vellum/releases/latest)**

1. On that page, under **Assets**, download `Vellum_0.6.1_x64-setup.exe` (or a newer one).
2. Run the installer (NSIS). Windows may warn you, because it is not signed with a trusted certificate: click **More info → Run anyway**. If there is no such button, see [Unsigned installer](#unsigned-installer-and-windows-warnings) below.
3. Launch Vellum from the Start menu or pin it to the taskbar.

From v0.6.1 on, Vellum tells you about a new version and installs it after **Update now** and **Restart now**. To update an older one, run the new installer over it. Your data stays. All versions are on the [Releases page](https://github.com/SYcstA/Vellum/releases).

---

## Overview

Vellum is a modern, lightweight desktop productivity application that blends seamlessly into the user's workflow. It features a frameless, translucent glassmorphism UI that defaults to a centered **95% screen ratio**, allowing the desktop wallpaper to shine through — no clunky window chrome, no jarring transitions, just your work, layered over your desktop.

Built on **Tauri 2** (a native Rust shell + a React/TypeScript frontend), Vellum uses the WebView2 that Windows already has instead of shipping its own browser. Most of its size is the built-in ambient recordings. The whole thing feels less like an Electron app and more like a native OS component.

<div align="center">

![Vellum Dashboard](./docs/screenshot-dashboard.png)

*The Vellum dashboard — frameless, centered, glass.*

</div>

---

## What's New in v0.6.1

### Updates
- When there is a new version, Vellum tells you. **Update now** downloads it from GitHub and checks it while you go on. Press **Restart now** when it suits you: Vellum closes, updates and opens again.
- Not now? Be reminded tomorrow, in 3 days or in a week, or turn it off with **Don't remind me**. **Settings → General → Tell me about new versions** turns it on again.
- To know about a new version, Vellum asks GitHub when it starts and once a day. None of your data is sent; GitHub sees what any website sees, such as your IP address. While this is off, it asks nothing by itself. **Check for updates** always works.
- **Fixed:** updating by opening the installer turned **Launch on System Startup** off. If you came from an older version that way, please check that setting once.

### Keyboard
- In Calendar, the arrows move from day to day and Page Up and Page Down from month to month.
- Sound's bar in the Dashboard can be moved with the arrows and made wider with Shift and an arrow.

### Fixed
- Settings shows a new backup copy right away, also when it is made while the window is open.
- Tags, dates and buttons are easier to read, most of all on a see-through widget.

---

## What's New in v0.6.0

### To-Do
- **New** starts with the tag and the day you are looking at, and the task you add is scrolled to and marked.
- The list can be sorted by deadline. Your own order stays as it was and comes back when you switch.
- Edit Task no longer closes when you select text past its edge, and both forms have the same field for tags, with suggestions.
- A double click on a name renames it and nothing else. Days read Today, Tomorrow or Tue 15 Dec.

### Notes
- A new note is written in the full editor and opens right after you save it.
- Notes never load anything from the web. A picture that lives on a website shows as a placeholder, because opening it would tell that website you read the note.
- Typing stays quick with hundreds of notes.

### Undo
One task or note is deleted right away, without a question. **Undo** stands for 8 seconds as before, `Ctrl + Z` does the same, and the time waits while you point at it.

### Your Data
- If the data file is damaged, Vellum offers to put back the newest daily copy. The damaged file is kept.
- The daily copy can also go to a second folder, like a USB drive or OneDrive: **Settings → Data → Second copy**.
- If a save fails, only that change is taken back.

### Keyboard and Settings
- Every dialog and the date picker work without a mouse, and the picker has **Today** and **Tomorrow**. On the Dashboard, arrows move a widget by its header and `Shift` with arrows resizes it.
- Settings has four pages: Look, General, Reminders and Data.
- With a Windows contrast theme, focus and switches are visible.

---

Older versions: [CHANGELOG.md](CHANGELOG.md).

---

## Core Features

### Smart Widgets
Independently draggable, resizable widgets for **To-Do**, **Notes**, **Calendar**, **Focus**, **Sound** and an **Activity Log** (opened from Settings → Look). Widgets are kept on screen, even after resolution changes or monitor unplugs.

<div align="center">

![Vellum in Floating mode](./docs/screenshot-widgets.png)

*Floating mode: every widget and the Dock in a window of its own.*

</div>

### Ghost Mode (Escape Hatch)
Need to click *through* Vellum to interact with the desktop underneath? Toggle **Ghost Mode** from the title bar, or from the tray in Floating mode. Vellum becomes fully click-through — perfect for keeping a checklist visible while you work in another app. Press your configured shortcut (default **`Ctrl + Alt + G`**) at any time to instantly restore interactivity.

### Bi-directional Note ↔ Task Linking
A task shows its linked notes by name, and a note shows its linked tasks under its title: one press opens the other side. **+ Link** in a note, or **Link notes** on a task, opens a searchable list to link and unlink. A tag in that list links the note to all tasks that have it, new ones included.

### Persistent State
Vellum remembers your **window size**, **widget positions**, **theme** (Dark Glass · Frosted Light · Pure Black), **opacity**, **wallpaper**, **display mode**, **size**, **Ghost Mode shortcut**, and **drag-reorder positions** across every session.

<div align="center">

![Themes](./docs/screenshot-themes.png)

*Dark Glass · Frosted Light · Pure Black*

</div>

### Autostart Ready
Flip a single toggle in Settings to launch Vellum silently in the background on system boot. Hides to the tray on close; one click to bring it back.

---

## Unsigned installer and Windows warnings

The Vellum installer is signed only with a **self-signed certificate**, which Windows does not trust (a trusted one costs money and Vellum is a hobby project). Windows therefore treats it like an unsigned installer from an unknown publisher:

- **SmartScreen** ("Windows protected your PC"): click **More info → Run anyway**. SmartScreen reputation is per file, so a brand-new release can trigger it even though nothing is wrong.
- **Smart App Control (SAC)**: if SAC is **On** (Windows Security → App & browser control → Smart App Control), Windows blocks installers without a trusted signature outright, with **no** "Run anyway" button. This is a Windows policy, not a fault in the installer. Vellum does not ask you to turn SAC off; switching it off is permanent until Windows is reset, so decide that for yourself. Instead, build Vellum from source on your own machine (see [Local Development](#local-development)), or wait for a release with a trusted signature.
- Antivirus tools may also flag a new installer without a trusted signature. The full source is in this repository, and the installer is produced from a tagged commit by the [release workflow](.github/workflows/release.yml) on GitHub Actions.

Signing with a trusted certificate is not set up yet.

**Upgrading from v0.1.0?** Run the new installer over the old one. The NSIS installer detects the existing install, replaces only the binaries, and leaves your data directory (`%APPDATA%\com.osvaldo.vellum\`) untouched. On first launch, v0.2.0 automatically migrates your database (adds the new `Task_Tags` pivot and `Position` ordering columns) — no manual steps needed.

---

## Local Development

**Prerequisites:** Node.js 20+, Rust toolchain, and the platform-specific Tauri prereqs ([see Tauri docs](https://tauri.app/start/prerequisites/)).

```bash
# Install dependencies
npm install

# Run in dev mode (hot-reload on the frontend, Rust rebuilds on change)
npm run tauri dev

# Build a production installer (.exe + NSIS bundle)
# Output: src-tauri/target/release/bundle/nsis/Vellum_0.6.1_x64-setup.exe
npm run tauri build
```

---

## Tech Stack

| Layer | Tech |
|---|---|
| Native shell | Tauri 2 · Rust |
| Frontend | React 19 · TypeScript 5 · Vite 7 |
| Styling | Tailwind CSS 4 + custom glassmorphism design tokens |
| State | Zustand 5 (persisted via `localStorage`) |
| Persistence | SQLite (via `tauri-plugin-sql`) |
| Rich Text | TinyMCE 8 (self-hosted) |
| Drag & Drop | `@hello-pangea/dnd` |
| Icons | `lucide-react` |

---

## License and Credits

Vellum's own source code is under the [MIT License](LICENSE). The app you install also contains [TinyMCE](https://www.tiny.cloud/), the note editor, under the GNU General Public License (version 2 or later). The installed program as a whole is therefore distributed under the [GNU GPL version 3](licenses/GPL-3.0.txt); its complete source is this repository.

- **Sounds:** 48 recordings by 42 people on freesound.org, all CC0. Every title, author, source and change is in [CREDITS.md](src/assets/sounds/CREDITS.md).
- **Music:** the free albums are CC0, CC BY or public domain. Every title, artist, source, licence and change is in the app: **Sound**, **All albums**, **Credits**.
- **Software:** the libraries Vellum is built with, and their licence texts, are in [THIRD-PARTY-LICENSES.txt](THIRD-PARTY-LICENSES.txt).

---

<div align="center">

Developed with ❤️ by **YcstA**.

</div>
