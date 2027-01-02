# Changelog

What was new in the older versions of Vellum. The newest ones are in the [README](README.md).

---

## What's New in v0.5.3

### Your Data Is Safer
- Vellum saves a copy of all data by itself once a day (the last 7 are kept) and before a Factory Reset, in `%APPDATA%\com.osvaldo.vellum\backups\`. **Settings → Data** shows when the last daily one was made; **Open folder** shows them, and **Import…** puts one back.
- An import or a Factory Reset now happens as a whole or not at all. If it fails, nothing has changed.
- When a change cannot be saved, To-Do and Notes say so. The form stays open with what you typed, and the text of a note is kept and tried again.
- If your data cannot be opened, Vellum says that and offers **Try again** instead of showing empty lists.

### Undo
For 8 seconds after you delete a task, a note or a tag, **Undo** brings it back with its tags and links. A tag also brings back the tasks that were deleted with it, and its question says how many those are.

### Reminders on Their Own Day
A **Remind on** day now also works with the daily summary off, and one that passed while Vellum or the PC was off is made up for once. With **Settings → Reminders → Also remind when Vellum is closed** it comes after Quit too, also without the summary. The task form says when the reminder comes, and tells you if Windows has notifications of Vellum turned off.

### Check for Updates
**Settings → General** ends with the version you have and a **Check for updates** button. Vellum asks GitHub only when you press it, never by itself.

### Fixed
- A new note with only a title is saved empty, not with a placeholder text in it.
- Renaming a tag to a name that is taken says so, instead of doing nothing.
- **Launch on System Startup** says when it could not be switched, and why.

---

## What's New in v0.5.2

### New Icon
- A white V on indigo that stays readable at the size of the taskbar and the tray. The Dashboard shows the same mark.
- After an update, the installer has Windows draw the icons again, so shortcuts do not keep the old one.

### Archive for Notes
- When all tasks linked to a note are done, Vellum asks whether to archive it. Uncheck **Ask every time** and your answer holds from then on; **Settings → Notes** changes it: **Ask**, **Archive** or **Keep**.
- Archive any note yourself with the button next to its name. Archived notes stand below the list, can still be opened, searched and linked, and come back with one press.
- Notes are moved by the same dotted handle as tasks.

### Tray Icon
A left click opens Vellum right away. A right click opens the menu: show or hide, Ghost Mode, Quit.

---

## What's New in v0.5.1

### Linking Notes and Tasks
- Under a note's title you now see its linked tasks, with what is done. Press one to open it in To-Do; the small **x** unlinks it.
- **+ Link** next to them opens one list with a search field: open tasks, finished ones and tags. A press links or unlinks at once, and the list stays open. It replaces **Link to tags…** at the bottom of the note.
- A tag now says what it does, for example "All tasks tagged Home: 5 tasks, 2 done, plus any added later".
- Linking a note to a single task no longer links new tasks that share a tag with it, unless the note is linked to all tasks with that tag and there are at least two.
- In To-Do, a task shows its linked notes by name, and one press opens a note. **Link notes** uses the same list. All existing links stay.

### Sound
- Free songs have one short name in every list, classical ones with their composer: "Beethoven: Für Elise". Full credits are still under **Credits**, and your own music keeps its artist.
- **All** and **None** check or uncheck all albums, all songs of an album, and the songs to download at the first start. The song that plays goes on.

### Focus on a Task
The timer button on a task no longer starts at once. It asks for the minutes and whether to shrink, and nothing begins before **Start focus**. Uncheck **Ask every time** to start directly; **Settings → Ask before focusing on a task** turns the question back on. A running session is only replaced after you agree.

### Floating Mode
- A new install first asks how you want to use Vellum: **Dashboard**, all widgets in one window, or **Floating**, each widget in its own. Switch anytime from the Dock.
- The first time you turn on Floating mode, the open widgets are laid out neatly for your screen, as with **Tidy up widgets**. Places you already have are never changed.
- **Alt+Tab** and the taskbar now show one **Vellum**: the Dock. Choosing it brings all open widgets to the front; pressing a window with the mouse brings only that one.

### Fixed
The **…** button of the note toolbar no longer falls onto a second row in a narrow Notes window.

---

## What's New in v0.5.0

### One New Look
Every window was redrawn in the same calm style: lists without boxes, one kind of checkbox, switch and tab, clearer text in all three themes. To-Do shows more tasks at once, the Calendar uses its full height and marks overdue days with a diamond, the Activity Log is sorted by day, and the note editor has a smaller toolbar. Nothing moved out of reach: buttons, texts and shortcuts are the same.

### A New Sound Player
**Sound** is now a tall panel for the side of the screen or a flat bar for a corner. One button switches, and each keeps its own place. Under **All albums**, press an album by its name or cover to open it and a song to play it. The small boxes choose what plays by itself; an unchecked song is skipped but still plays when you press it. Star a song to add it to **Favorites**. **Ambient** and **Only while focusing** work as before.

### More Free Music, Song by Song
The free albums now hold 136 songs in 12 albums. They are still not in the installer: download or remove whole albums or single songs (a full album is about 20–68 MB) and play them offline. Downloads show their overall progress and can be cancelled or retried. On a new install, Vellum asks at the first start which songs you want. Your own folders are still under **Your music**, added with **Add folder**; nothing in them is copied, changed or deleted. They show the cover, title and artist stored inside the songs, and pressing the cover inside an album lets you choose another image.

### Widgets and Dock
- **Settings → Tidy up widgets** now lays out the open widgets by importance, in the Dashboard and in Floating mode.
- A widget you press or open comes to the front, and takes a free place if there is one. Opening a widget no longer makes it smaller, and it keeps its place at every Size and after Mini Mode.
- If you already used Floating mode: widgets you never moved now start in new places and may cover ones you did move. **Tidy up widgets** sorts them out.
- The Dock starts with what is used most: To-Do, Focus, Calendar, Notes, Sound. A short line marks what is open. The Dashboard Dock has a **Floating** button and shows icons only when narrow. In Floating mode, Pin is an icon in the Dock's corner.
- The **Activity Log** now opens from **Settings**.

### Notes Fixes
A note linked to a tag now stays linked to tasks that have it as a second tag; before, that link was gone after a restart. Opening another note puts an unsaved new note aside, and **Continue draft** brings it back. The note editor has the same thin scrollbar as the rest of Vellum, and scrollbars are visible in the Light theme.

---

## What's New in v0.4.0

### Floating Mode
**Settings → Display: Floating** puts every widget and the Dock in a window of its own, to drag, resize and stack with your other apps. Each can be pinned to stay on top, and their places are remembered apart from the Dashboard ones. Switching modes needs no restart. Wallpaper and widget opacity belong to the Dashboard.

### Size and Fit to Screen
**Settings → Size** scales Vellum from 0.5x to 2x. With **Fit to screen** on (the default), a window moved to another monitor keeps the same share of the screen. On the Dashboard, widgets now start centred, and **Tidy up widgets** puts them back in order.

### Focus Timer
Open **Focus** from the Dock and press **Start focus**; no task needed. The default is 25 minutes of focus and a 5 minute break; both can be changed. To focus on a specific task, use the timer button on its row in the To-Do list. When a session or a break ends you hear a short chime and get a Windows notification (pick another sound, or none, from the speaker icon), the break starts by itself, and the session is written to the Activity Log. The widget shows how many sessions and minutes you finished today.

If the PC sleeps or Vellum is closed during a session, the timer comes back paused. That time isn't counted.

### Mini Mode
While you focus, the dashboard shrinks to a small pill that stays on top of other apps. It shows the time and the task, and has buttons to pause and to bring the dashboard back. Drag it anywhere; it remembers its place. In Floating mode only the Focus window shrinks. Turn off **Shrink on Start** if you prefer to keep the dashboard open.

### Sound
Open **Sound** from the Dock. **Music** plays your own files: add a folder and every subfolder in it becomes an album (mp3, m4a, ogg, opus, flac, wav). Nothing is copied or changed. **Get free albums** in the album list offers free albums, from lounge and lo-fi to piano and Christmas. They are not in the installer: download the ones you want, play them offline, and remove them whenever you like. Check the albums and songs you want to hear; an unchecked song is skipped but still plays when you click it. Star a song to add it to **Favorites**, at the top of the album list. **Ambient** has 19 sounds, from rain, waves, birds and a cafe to a train, typing and white, pink or brown noise. Mix as many as you like, each with its own volume; some have levels, such as light, steady and heavy rain in a car. With **Only while focusing** on, sound plays during a focus session and stops for breaks and pauses. Sound credits: [CREDITS.md](src/assets/sounds/CREDITS.md).

### Repeating Tasks
Give a task a **Repeat**: daily, weekdays, weekly, monthly or yearly. Check it off and the next one appears, with the same tags, linked notes and reminder distance. Missed ones never pile up, and unchecking takes the new one back. Yearly plus "Remind me on" works well for birthdays.

### Nothing Lost on Quit
Quitting, also from the tray, first saves the note or draft you are still typing.

### Quiet Start with Windows
With **Launch on System Startup** on, Vellum now waits in the tray after sign-in instead of opening the dashboard.

### Reminder Sound in Do Not Disturb
Deadline reminders now make a sound. **Settings → Deadline Reminder → Play sound in Do Not Disturb** keeps them audible while Windows is in Do Not Disturb. The pop-up itself still follows your Windows settings.

---

## What's New in v0.3.0

### Backup & Restore
**Settings → Backup** exports everything (tasks, notes, tags, links, activity log) to a single `.json` file and imports it back. Importing validates the whole file first, shows what it contains, saves a safety copy of your current data to `%APPDATA%\com.osvaldo.vellum\backups\`, and only then replaces your data.

### All Shortcuts in One Place
**Settings → Shortcuts** lists every hotkey with where it works (Ghost Mode, New note, Search notes). Click a key box and press a new combo to change it; Reset restores the default.

### Deadline Reminder
Turn on **Settings → Deadline Reminder** for one daily notification at a time you type in (24-hour clock). It lists open tasks that are overdue or due today, plus anything due within the next *N* days (you choose *N*, `0` = only today and overdue). Any task can also get its own **Remind on** date in the task editor (past days can't be picked). Opening Vellum after the set time still shows the day's notification once. Enable **Also remind when Vellum is closed** and a Windows scheduled task wakes Vellum in the background at that time, even after Quit.

### Never Lose a Draft
An unsaved **New Note** is autosaved and comes back after closing the widget or restarting. With Notes open, **Ctrl + N** starts a new note and **Ctrl + F** jumps to note search (both rebindable). While your caret is inside the note text, Ctrl + N still works, but **Ctrl + F opens Find & Replace for that note** instead; click outside the text first to reach note search.

### Finished Late
A task completed after its deadline keeps a small orange mark. The Calendar keeps the green tick and adds a small orange dot on those days; clicking the day lists them under *Completed late* together with the date they were due.

### Polish & Fixes
- Ghost Mode hotkey is now **Ctrl + Alt + G** (the old Alt + G is migrated automatically); rebinding uses the physical key and keeps your old hotkey if the new one is taken.
- Launching Vellum twice focuses the running window instead of opening a second copy.
- Links in notes open in your browser on click; right-click for Link / Open / Remove. YouTube, YouTube Music and Spotify links get a badge.
- The rich-text editor loads only when you open a note, so the app starts with a much smaller bundle.
- Fixed: wrong text colour after switching themes, unreadable dialogs in dark mode, completed tasks appearing twice in the calendar popup.

---

## What's New in v0.2.0

### Rich Text Notes (TinyMCE)
Notes now use a full **TinyMCE 8.6** rich-text editor — bold, italic, lists, links, headings, and more. Legacy plain-text notes are auto-converted to HTML on open, so no data is lost on upgrade. The editor is fully themed to match each widget skin (Dark Glass, Frosted Light, Pure Black), including toolbar icons and overflow menus.

### Multi-Tag Tasks (M:N)
Tasks now support **multiple tags** simultaneously. The primary tag is shown as the first chip; extra tags appear alongside it. Add and remove tags freely from the task edit form. The SQL layer uses a proper `Task_Tags` pivot table with ON DELETE CASCADE, so deleting a tag cleans up gracefully.

### Drag & Drop Reorder
Drag the **grip handle** (⠿) on any pending task or note to reorder it. Order is persisted to SQLite via a `Position` column — reopen the app and the order is exactly as you left it. Drag handles are hidden automatically when a filter or search is active to prevent confusing reorder semantics.

### Resizable Notes Splitter
The note list and editor panes in the Notes widget are now separated by a **drag-to-resize splitter**. Pull it left or right to give more room to the list or the editor. The width is saved to localStorage and restored on next open.

### Search Everywhere
- **Task search** — filters by task title or any of its tags.
- **Note search** — searches note titles and the full rich-text content (HTML stripped before matching).

### Activity Log — Simple & Advanced Modes
The Activity Log now has a **Simple / Advanced** toggle in its header.
- **Simple** shows a one-line summary per action.
- **Advanced** shows a delta breakdown: what was renamed, which deadline changed (`old → new`), which tags were added or removed (`+[A] −[B]`), and how many characters changed in a note edit (`±N chars`).

### Rebindable Ghost Mode Shortcut
The Ghost Mode hotkey is no longer hardcoded to `Alt+G`. Open **Settings → Ghost Mode Shortcut**, click the button, and press any modifier + key combo. The new shortcut is saved, applied immediately in the Rust backend, and shown live in the Ghost button tooltip.
