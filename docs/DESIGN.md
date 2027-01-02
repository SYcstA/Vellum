# Vellum: how every window looks

The Sound player and the Dock are the reference. The code of these rules is `src/components/ui.tsx` (parts), `src/components/Overlay.tsx` (dialogs, dropdowns), `src/components/WidgetFrame.tsx` (window and header), `src/utils/glass.ts` (surfaces) and `src/App.css` (what classes cannot do). Use those parts; do not write a second version of one in a window.

The work windows are calmer than the player: no colour wash, no pictures, no ornament. Rows on glass, not cards on glass.

## Type

One family (`--font-sans`), three weights: 400, 500, 600. No monospace, no capitals, no letter spacing of its own. Numbers, dates, times and sizes get `tabular-nums`.

| Size | For |
|---|---|
| 11 px | Second lines, tags, tabs, small buttons, switches, weekday names |
| 12 px (`text-xs`) | Rows of a dense list, choices in a dropdown, empty states |
| 13 px | Main text of a window (tasks, note names, fields), window title, group headings, dialog text and buttons |
| 14 px | Name of what is open (album, note), text of the note editor |
| 15 px | Title of a dialog, the one thing a window shows (song) |
| above | Only the Focus clock (48 px, 600) and the pill's (20 px, 600) |

600 is for headings and titles, 500 for controls and the current row, 400 for everything else. 10 px exists only under the album covers.

## Ink

| Class | For | Light |
|---|---|---|
| `text-white/90` | Text, headings, what is on | black 88% |
| `text-white/80` | Choices, strong icons | black 80% |
| `text-white/70` | Words on quiet buttons, text of a question | black 70% |
| `text-white/60` | Second lines, placeholders, icons, what is off | black 64% |
| `text-white/50` | Icons only, never text | black 50% |

`text-white/60` is the faintest text: fainter fails 4.5:1. On a window whose opacity is set below 70% it gets stronger by itself (`--more`, from `glassStyle`), and so do `text-indigo-300` and `text-red-300`, which stand on a tint of their own colour. Write the dark classes only; the light map in `App.css` turns them round, hover included. No `isLight`, no `tw()`, no `gray-*`. White that must stay white (on a filled button it does by itself) needs an inline style. A `!` in front of a colour class stops the light map.

## Colour

- **Indigo** means the one main action, and what is active or current: `MAIN`, `SOFT`, `text-indigo-300`, focus rings. At most one `MAIN` per window or dialog.
- **Emerald** means on or done: switches, completed.
- **Amber** (`warn`, `text-amber-300`) means it needs a look: due, paused, not found, late.
- **Red** (`text-red-300`) means wrong or gone for good: overdue, errors, delete.
- **Sky** only for Ghost Mode.

Colour never carries a meaning alone: there is a word, an icon or a name for screen readers too. No gradients, no coloured bars down a side, no glow.

## Surfaces

| | Glass | Light | Pure Black |
|---|---|---|---|
| Window (`glassStyle`) | near-black 55% of the opacity, blur | near-white 82% of it, blur | 9 9 11, no blur |
| Floating window, pill (`pillStyle`) | near-black 95% | near-white 95% | 9 9 11 |
| On top: dialog, dropdown, card of a day (`useSheet`) | 21 22 27, solid, with a shadow | 250 250 252, solid | 9 9 11 |

All of them carry `glass-noise` (grain) and `relative` or `fixed`. Inside a window there are only tints: `bg-white/5` for fields and quiet buttons, `bg-white/10` for hover and the current row. Never a card in a card, never a second blur.

Themes differ in surface and ink, never in layout, size or wording.

## Space and shape

- Window: 16 px from the sides (`px-4`), also in the header. Scrolling lists: `pl-4 pr-2` with `[scrollbar-gutter:stable]`, so the scrollbar stands in the margin. Under the last row 16 px.
- Between groups 16 px, from a heading to its group 8 px, between controls of a group 6 to 8 px, between an icon and its word 6 px.
- Heights, set in the shared parts and nowhere else: field, select and date 32 px, `NUMBER` 28 px; row 30 px with one line, 38 px with two; buttons `LARGE` 32 px, `SMALL` 26 px; icon buttons 28 px, `small` 24 px. Nothing that takes a click is under 24 px.
- Radii: window and dialog 16, dropdown 12, field, button and row 8, tabs 10 around 8, checkbox 5, tag 6. A button is round only in the player.
- Hairline `border-white/8` where something fixed meets something that scrolls: under the header, above a footer. Not between rows, not around groups.

## Parts

**Header.** `WidgetFrame` draws it: 13 px title, then `headerExtra`, then Pin and Close in a floating window. In `headerExtra` go `IconButton small`, one `SOFT` + `SMALL` button, or `Tabs`. On the Dashboard it takes the keyboard: arrows move the widget, Shift and arrows resize it, 10 px each. The ring is the only sign of it.

**Buttons with words.** A kind and a size: `` `${MAIN} ${LARGE}` ``.

| Kind | For |
|---|---|
| `MAIN` | The one thing to do here |
| `SOFT` | The main action where it is only offered, not asked for (New, New note) |
| `QUIET` | Every other button |
| `PLAIN` | Cancel, Skip, Clear: next to a filled one, or least important |
| `SOFT_DANGER` | Opens the question before something big is deleted (a tag, all data); Discard |
| `DANGER` | The answer that deletes |

`LARGE` in dialogs and for a window's main button, `SMALL` everywhere else. Every button is as wide as its words; only the one that ends the narrow New form of To-Do fills it, and those of Focus share their row. A button says what it does; an icon in front only if it is recognised faster than the word.

**Icon buttons.** `IconButton` with lucide icons, stroke 1.75, 13 to 16 px. `name` is read aloud and is the tooltip; in a list it names the row (`Delete Groceries`). On: `text-indigo-300` with `fill`. Delete: `tone="text-white/60 hover:text-red-400"`.

**Checkbox.** `Box`, for everything that gets ticked, a finished task included. Quiet in a list, `strong` where choosing is what the screen is for. Give it a label or `aria-label`.

**Check all.** `CheckAll`: "3 of 14   All · None" above a list of boxes, or at the right of its title. Both words are always there; the one with nothing to do is dimmed.

**Switch.** `Switch` for on and off: the name on the left, the switch on the right, over the full width. `row` where it is one of the rows of a window (Settings, Focus): 12 px, and the name stays readable when it is off. Never a button that turns green.

**Tabs.** `Tabs` for one of 2 to 6 short choices, with effect at once: views, and settings such as Display, Size, Theme. More or longer choices: `Select`. In a header they are as wide as their words (`!auto-cols-auto`), so the title fits at the least width.

**Fields.** `FIELD`; the same height and radius as `Select` and `DatePicker` next to it, icon 10 px from the edge and the text 6 px after it, arrow 10 px from the other edge. The placeholder is no label for something that stays on the screen filled in.

**Select.** `Select`: `field` in forms, `small` in rows, `bare` as a title (month, year).

**Numbers.** `NUMBER` for a field of two or three digits in a row (minutes, hours, days).

**Slider.** `Slider`; add `level` where it is not the main thing of the window.

**Heading of a group.** `HEADING`, as an `h3`. Something that belongs to the whole group stands on the right in the same line: its value, or its one or two `SMALL` buttons. In a window full of settings that line is often the whole group.

**Rows.** Checkbox or icon, then text (one line 13 or 12 px, second line 11 px at 60%), then what can be done, 24 px each. The current one `bg-white/10` and `text-indigo-200`, 500; hover `bg-white/5`; `rounded-lg`, 8 px beyond the text on both sides (`-mx-2 px-2`). No background of their own at rest. Actions show on hover and on `focus-within`, and always where there is no hover: `opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100`. What tells something (a star, a link count) is always there. A finished or left-out row goes to 60%. The actions lie over the end of the text, which fades out under them (`.task-title`, only its first line; `.song`): space is never kept free for buttons nobody sees. A free song is one name (`songName`) of at most two lines, without a second line. A drag handle stands in the margin left of the row, with the row's highlight 4 px further out around it, and is a `span`: the drag library starts nothing from a `button`. Tasks and notes have the same one.

**Put away.** What is done or archived stands below its list under one line that opens it, "Completed (3)", "Archived (2)": closed at first, its rows at 60%, never draggable. If one of them is open, or a search or a chosen day finds nothing else, it opens by itself.

**Log.** One quiet heading per day (`dayName`), then the text with its time on the right and the kind below it. The newest 300 rows, with Show older below. Only done (emerald) and deleted (red) have a colour.

**Tags.** `TAG` with a tint: tag `text-indigo-300 bg-indigo-500/15`, date `text-white/70 bg-white/5` (60% fails on a hovered row), due `amber`, overdue `red`, done `emerald`. Days are written with `dayName` (Today, Tomorrow, Tue 15 Dec), the whole date (`fullDay`) in the tooltip; overdue and late are also said in words. `TagField` is the field for the tags of a task, in every form. One that takes a click is 24 px high.

**Empty.** `EMPTY`: one short line, in the place of the list. No icon. Only when `loaded` is true: data that could not be opened gets `DataFailed` from `WidgetFrame`, never an empty text. It also gives the reason, and for a damaged file the newest copy with Put back a copy.

**New version.** `UpdateOffer`: in a card at the top of the Dashboard until one of its buttons is pressed, and first in Settings → General. One filled button (Update now), everything else `PLAIN`.

**Message.** `Message`: one line of 11 px about the last change in a window, under its header or in its dialog, red (`wrong`) for "Could not save.", with one `SMALL` button at the right if something can be done about it. `WidgetFrame` shows the one in `saveFailed` of To-Do and Notes by itself; the next change that is saved takes it away. What was typed stays where it is. After deleting a task or a note it shows "Task deleted" with "Undo" for 8 seconds in the same place. Ctrl+Z in that window does the same, and the time stands still while the line has the keyboard or the pointer.

**Dialog.** `Dialog`, or `ConfirmModal` for a question. 380 px wide, title, content, buttons at the bottom right with the filled one last. Never a dialog in a dialog, except a question. It keeps Tab inside, closes on Escape (`onClose`), starts on what has `autoFocus` and gives the keyboard back to what opened it. A press beside it closes it only when nothing was changed. An answer that deletes a lot starts on Cancel (`careful`). A question comes before deleting a tag or more than one thing, not before one task or note.

**Dropdown.** `POPUP` with `useSheet()`, placed by `usePlacedPopup`, over everything, the window buttons included; rows are `choice(chosen)`, 4 px from the edge. Its root carries `data-popup`; on Escape it closes itself, gives the keyboard back to its button and stops the key, so that a dialog below stays open. A grid of days has one Tab stop; arrows and PageUp/PageDown move within it.

**Links.** `src/components/Links.tsx`, the same from a note and from a task. `Linked` is one line of 24 px tints with an icon and a name, each 112 to 192 px wide, and "+3 more" for the rest; a finished task is struck through with an emerald check. `LinkPicker` is the dropdown to link and unlink, `LinkedList` the one with everything linked. Both have an x at the top right, because at the least size they fill the window. The last named group of a long list stays in sight at its lower edge, with an arrow down while its rows are further below.

**Note editor.** TinyMCE's own skin stands in a CSS layer (`editorSkin.css`), so plain rules win from it: toolbar buttons 28 px as `IconButton`, menus as dropdowns, its dialogs as `Dialog`. Its icons are lucide too (`editorIcons.ts`). What a note can hold (headings, lists, tables, code, quotes, pictures, links) is styled in `RichTextEditor.tsx`, with the inks of this page; monospace only for code. Links to YouTube, YouTube Music and Spotify are tags with an icon of their own. The line under the toolbar turns indigo while the keyboard is in the text.

**A new note** uses the same editor, with Cancel and Save in a footer. Nothing from the web is loaded: a 28 px tint with an icon says "Picture from the web, not shown" in its place.

**Settings** has four pages as `Tabs`: Look, General, Reminders, Data. Look comes first, and the open page is kept until Vellum quits.

**Ghost Mode.** The Dock, floating or not, shows the sentence that says how to get out in place of its buttons.

**Wide windows.** Controls do not stretch with the window: Focus stops at 320 px, Settings at 448 px, the text of a note at about 90 characters. The list of notes is a quarter of the window, 140 to 220 px, until it is dragged.

**Scrolling.** `fade-end` on everything that runs to a fixed edge or to the end of the window, dialogs and the note text included: its last 16 px fade out instead of being cut. It goes on the box that scrolls, with 16 px padding below its content; a line that never scrolls (a heading, a `summary`) stays out of it.

**Logo.** `logo.svg`, a white V on an indigo square, is the only drawing of it: the app icon, the README and the 40 px mark at the top of the Dashboard. The same on every theme. `logo-small.svg` is its bolder version for icons up to 24 px and the tray (`tray.png`). After a change: `python scripts/icons.py`.

**First start.** One dialog, one question per page: Dashboard or Floating, two large choices with a drawing and no marked one, a press goes on; then the music. The bar with the buttons is called "Dock" in every text.

**Card in a window.** What opens inside a window takes its room from the rest and covers nothing: the weeks of the calendar share the height with the card of a day.

## Focus, hover, motion

- Keyboard focus: `RING`, 2 px indigo, on everything that can have it; `focus-visible:ring-inset` where a scrolling box would cut it. Fields show a 2 px indigo edge, filled buttons a white line inside the ring. Nothing removes it without putting another in its place.
- Windows contrast themes: the `forced-colors` block at the end of `App.css`. A control that shows its state only by a fill or a ring needs a rule there.
- Hover: one step more ink or `bg-white/10`; 120 to 150 ms. Nothing moves, except the Dock's icons.
- Motion only shows that something changed: a new page 160 ms (`sound-page`), a switch or arrow 150 ms. Everything stands still with `prefers-reduced-motion`; put animations in the `no-preference` block in `App.css`.
- Off: 40% and no hover.

## Looking at it

The render script draws every window in every state and theme and reports text under 4.5:1, cut text, targets under 24 px, controls without a name and controls without a visible focus. How to run it is at the top of `render.py` in the work folder (`design-all\harness`).
