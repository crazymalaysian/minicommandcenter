# Command Hub

Touch dashboard for the 1920×720 mini monitor: today's meetings across the top, music control, Claude Code status + usage, Outlook calendar and app shortcuts. When a Claude Code session is waiting for you, a large alert covers the Claude and calendar list panels until you dismiss it or answer.

![Command Hub showing music controls, Claude Code sessions and usage, app shortcuts and a calendar](docs/screenshot.png)
*Shown with made-up data.*

## Requirements
- Windows 10 or 11
- [Node.js](https://nodejs.org) 22 or newer
- A wide second screen, ideally a touch screen (built for 1920×720)
- Claude Code, only for the session and usage panel

## Setup
Install [Node.js](https://nodejs.org) and [Git](https://git-scm.com) first, then run these in PowerShell:

```powershell
git clone https://github.com/crazymalaysian/minicommandcenter.git
cd minicommandcenter
npm install
copy config.example.json config.json
```

`npm install` also downloads Electron. Then:

1. **Calendar:** open `config.json` and replace the example `icsUrl` with your Outlook ICS link (Outlook on the web → Settings → Calendar → Shared calendars → Publish a calendar → ICS link). Replace or delete the example `calendars` entry too.
2. **Start it:** double-click `start.vbs` (or run `npm start`).

Optional:
- **Claude Code panel:** `node scripts/install-hooks.js` adds hooks and a status line to `~/.claude/settings.json` (a backup is written next to it). Undo with `node scripts/install-hooks.js --uninstall`. Run the uninstall before moving or renaming the folder.
- **Run at login:** press Win+R, enter `shell:startup`, and put a shortcut to `start.vbs` in that folder.
- **Restart if it stops:** `powershell -ExecutionPolicy Bypass -File scriptsinstall-keepalive.ps1` adds a scheduled task that brings the hub back within 2 minutes (not after tray → Quit; running `start.vbs` again re-arms it). Remove it by running the same command with `-Uninstall`.

## Config (`config.json`)
| key | default | |
|---|---|---|
| `icsUrl` | — | Outlook ICS link (or a local .ics path for testing) |
| `calendars` | `[]` | more feeds: `[{ "name": "Google", "url": "https://calendar.google.com/calendar/ical/.../basic.ics", "color": "#4fd1a5" }]` — Google: Settings → your calendar → Integrate calendar → *Secret address in iCal format* |
| `liveUsage` | `false` | `true` shows account-wide Claude limits — see Privacy |
| `chime` | `false` | soft two-note chime when a Claude session starts waiting |
| `theme` | `dark` | `dark`, `light` or `system` (match Windows) — also set from the ⚙ button (bottom right of the calendar) |
| `font` | `Segoe UI` | one of the 20 fonts in `src/settings.js` — also from the ⚙ button |
| `apps` | WhatsApp, Claude, Teams, Spotify, Chrome, Files, Calculator | shortcuts: `[{ "id": "notes", "name": "Notes", "aumid": "<AppID from Get-StartApps>" }]` replaces the list — also from ⚙ → Shortcuts (up to 8, picked from your Start menu) |
| `background` | `frosted` | `frosted` (your Windows wallpaper behind glass panels) or `solid` — also from ⚙ → Look |
| `calendarColors` | none | colour per calendar name, e.g. `{ "Outlook": "#ff6b6b" }`, overriding the calendar's own — picked from ⚙ → Calendars |
| `displaySize` | widest 2:1 screen | e.g. `"1920x720"` to pick the hub monitor by resolution |
| `calendarDays` | 3 | today + N-1 days |
| `calendarRefreshMinutes` | 5 | |
| `sessionAgeOutMinutes` | 30 | idle sessions disappear after this |

## How it works
- `electron/main.js` — the app: a frameless window on the mini monitor with no taskbar button. The window is closed while the monitor is unplugged, to save memory and power, and reopens when it's reconnected. Runs `server.js` inside itself (unless a server is already running). Tray icon: Reload / Move back / Quit.
- `server.js` — 127.0.0.1:7777, pushes state to the page over SSE.
- `bridge/media.cs` — Windows media controls (any player) via WinRT: play/pause/skip, shuffle, repeat, album art; plus the Windows master volume (`bridge/volume.cs`). `npm install` compiles it to `bridge/media.exe` with the C# compiler built into Windows (about 5 MB of memory). If that build isn't available, the hub falls back to `bridge/media.ps1`, the same thing as a PowerShell script (about 40 MB); set `HUB_MEDIA_BRIDGE=ps1` to force it.
- `bridge/app-icons.ps1` — saves each shortcut's own icon to `data/icons` (once; delete the folder to refresh). Tiles open apps with `explorer.exe shell:AppsFolder\<AppID>`.
- `bin/hook.js` — Claude Code hook → `/hook` (silent, ≤0.5 s, always exit 0). Each session shows its latest step ("Edited server.js"); shell commands appear only by their description, never the command text.
- `bin/statusline.js` — status line → `/statusline` for 5-hour / weekly limit %. Without it (e.g. desktop-app only) the hub shows token totals from `~/.claude/projects` logs.

Calendar: a day ribbon across the top (swipe it sideways) shows today's meetings (earlier ones faded, a red line for now). Below it, today and the coming days sit in two columns you can swipe. Tap any block or event for its details (time, location, organiser, description) and a **Join meeting** button for Teams / Meet / Zoom links. Teams links open straight in the Teams app.

Burn-in: the layout drifts a few pixels around a small ring every 3 minutes (always on).

Restarting: tray icon → Quit Command Hub, then run `start.vbs`. Running `start.vbs` while it's open just puts the window back.

Tests: `npm test`

## Privacy and security
- The server listens on `127.0.0.1` only and refuses requests that come from other websites. Other programs running on your PC can still reach it.
- Your calendar links stay in `config.json`, which git ignores. A calendar link gives read access to your calendar, so don't share it.
- Token totals are read from the Claude Code logs in `~/.claude/projects`.
- `liveUsage` is off by default. When on, the hub reads the login token Claude Code saved in `~/.claude/.credentials.json` and sends it only to `api.anthropic.com` to fetch your usage limits. It never changes or refreshes the login. That endpoint is not a documented public API and may stop working.

## Licence
MIT — see [LICENSE](LICENSE).

This is a personal project, not affiliated with or endorsed by Anthropic, Microsoft, Spotify or Meta.
