<div class="cover" markdown="1">
<div class="logo">E</div>

# Eyambastudio
<div class="sub">Complete guide to the church audiovisual control room — projection, cameras, video switching, recording and streaming</div>

<div class="meta">Version 0.2 · December 2026 · Designed by Mission Charismatique Les Affranchis (Mica Church) · Developed by Onesime Mbulayi · AGPL-3.0 licence</div>
</div>

<div class="toc" markdown="1">
[TOC]
</div>

## 1. Overview

Eyambastudio is a complete, **free and local** audiovisual control room, developed to help low-income churches prepare and run their services well. It was designed by **Mission Charismatique Les Affranchis — Mica Church** and developed by **Onesime Mbulayi**.

With a single computer, a projector and a few smartphones, a team of volunteers can:

- prepare the **order of service** (songs, verses, announcements, videos, countdown);
- project the **Bible** in several translations and **song lyrics** on the main screen, with a stage display for musicians;
- use **smartphones as wireless cameras** on the church Wi-Fi;
- do **live video switching** (scenes, lyric and verse overlays) with OBS Studio;
- **record** the service to the local disk;
- **stream** simultaneously to YouTube, Facebook, TikTok, Instagram or any RTMP service.

> Everything works **without Internet** and **without an online account**. Internet is only needed to stream to platforms. Data (accounts, songs, Bibles, recordings) stays on the church computer.

### What you need to know before starting

| Item | Role | Required? |
|---|---|---|
| Eyambastudio | Preparation, projection, cameras, control, recording, streaming | Yes |
| OBS Studio (free) | Video engine: camera mixing, scenes, overlays | For video only |
| FFmpeg (free) | Relay to several platforms and MP4 conversion | For streaming only |
| Second screen (projector, TV) | Audience screen and stage display | For projection |
| Smartphones | Wireless cameras | Optional |

The interface is available in **French** and **English**, in **dark mode** (default, suited to a dim control room) and **light mode**.

## 2. Installation

Installers are published on the *Releases* page of the project's GitHub repository. The detailed installation guide is in `docs/installation.md`.

### macOS

1. Download `Eyambastudio-<version>-mac-arm64.dmg` (Apple Silicon) or `Eyambastudio-<version>-mac-x64.dmg` (Intel), open it and drag **Eyambastudio** into *Applications*.
2. On first launch macOS may refuse to open the app because it is not notarized: **right-click → Open**, then confirm.
3. Allow local network access if macOS asks (needed for phones).

### Windows

1. Download `Eyambastudio-Setup-<version>-x64.exe` and run it.
2. If SmartScreen shows a warning, click **More info → Run anyway**.
3. On first start, accept the **Windows Firewall** prompt for private networks: without it, smartphones cannot connect.

### OBS Studio and FFmpeg

- **OBS Studio**: download from obsproject.com. In OBS, enable the WebSocket server (*Tools → WebSocket Server Settings*), note the port (4455) and the password.
- **FFmpeg**: macOS `brew install ffmpeg`; Windows: download a release build from ffmpeg.org and add its `bin` folder to the PATH, or set its path in *Settings → Video engine*. Eyambastudio detects FFmpeg automatically.

### Data folder

| System | Location |
|---|---|
| macOS | `~/Library/Application Support/Eyambastudio` |
| Windows | `%APPDATA%\Eyambastudio` |
| Linux | `~/.local/share/eyambastudio` |

It holds the database, the secrets vault, certificates, imported media, recordings, backups and logs. **Back up this folder** regularly (or use *Settings → Backups*).

## 3. First start

On first launch, a wizard asks for the **church name**, **language**, **time zone** and creates the **first administrator account** (password of at least 10 characters). Keep this password safe: there is no e-mail recovery.

![Login screen](img/en/01_connexion.png)
*The login screen. The language selector is at the top right.*

Each volunteer then signs in with a local account. Accounts are created by an administrator (see the Settings chapter). The username is the one chosen when the account was created: it is **not** an e-mail address.

### Forgotten password or username

The **Forgot password? Create an account** link under the sign-in button opens account recovery. It only works from the application installed on the control-room computer (not from a phone or another PC on the network): whoever has access to that computer already has access to the data.

![Account recovery](img/en/01b_recuperation.png)
*Account recovery: list of existing accounts, password reset or creation of an administrator.*

1. The list of **existing accounts** appears with their roles: you find the forgotten username.
2. **Reset password**: type a new password twice (at least 10 characters). Open sessions of that account are closed.
3. **Create an administrator account**: if no account suits, create a new one with full rights.
4. The username is copied into the sign-in form: enter the new password.

Every recovery is written to *Settings → Audit log* (author "Control-room computer").

> **Demo version.** In developer mode, `pnpm demo:seed` creates a fictional church with the accounts `admin` / `demo-admin-2026`, `projection` / `demo-projection` and `video` / `demo-video-2026`. These accounts do not exist in a normal installation.

## 4. Tour of the interface

![Home](img/en/02_accueil.png)
*Home: pre-service checklist and quick access.*

### The top bar

From left to right: the church name, then the **live status badges**:

- **Connected / Disconnected**: link with the local service. If "Disconnected" appears, restart the application.
- **Engine**: whether OBS is connected. "SIMULATED" means no real picture is produced (developer mode only).
- **REC**: a recording is running.
- **LIVE / REHEARSAL**: a stream is running (real or rehearsal).

On the right: the user's name and roles, the **FR / EN** button (language), the **☾ / ☀** button (dark or light theme) and **Sign out**.

### The left menu

| Page | Shortcut | Use |
|---|---|---|
| Home | Ctrl/Cmd+1 | Pre-service checks |
| Services | Ctrl/Cmd+2 | Orders of service and templates |
| Bible | Ctrl/Cmd+3 | Search, compare, project |
| Songs | Ctrl/Cmd+4 | Library and lyric projection |
| Media | Ctrl/Cmd+5 | Images, videos, logo |
| Cameras | Ctrl/Cmd+6 | Smartphones and other sources |
| Control room | Ctrl/Cmd+7 | Scenes, audio, recording, destinations |
| Streaming | Ctrl/Cmd+8 | Platforms and multistreaming |
| Recordings | Ctrl/Cmd+9 | Recorded files |
| Settings | Ctrl/Cmd+0 | Configuration |

### Light and dark themes

![Home in light mode](img/en/02b_accueil_clair.png)
*The same screen in light mode.*

Switch the theme with one click (☾ / ☀) in the top bar or in *Settings → Appearance* (dark, light or follow the system). The **output windows** (audience screen, stage display) always stay black: the theme only affects the operator screen.

### Rules shared by the whole interface

- **Nothing changes on the public screen before GO.** Everything goes to *Preview* first.
- Critical actions (GO, start a stream, record, delete) ask for **confirmation**.
- Every state is written out in words ("READY", "OFFLINE", "SIMULATED"…): never colour alone.

## 5. Settings

Settings are reserved for administrators, except *Appearance* and *About*.

### Church

![Settings: Church](img/en/11_param_eglise.png)

Display name, default language, time zone, main colour and **logo** (used by the *Logo* button of projection and by the OBS overlay).

### Accounts and roles

![Settings: Accounts](img/en/12_param_comptes.png)

Create one account per volunteer and assign one or more roles:

| Role | Can |
|---|---|
| Administrator | Everything, including accounts, displays, engine and backups |
| Projection | Bible, songs, media, services, audience and stage projection |
| Video | Cameras, scenes, recording, streaming |
| Audio | Engine audio mixing |
| Observer | Read-only (useful for a monitoring screen) |

An account can be disabled without being deleted. Every important action is written to the *Audit log*.

### Displays

![Settings: Displays](img/en/13_param_ecrans.png)

Connect the projector and, if you have one, the stage display. Click **Identify displays**: a number appears on each screen. Then assign the roles **Audience**, **Stage** or **Preview**. Output windows open automatically in full screen. An unplugged display keeps its role and resumes when plugged back in.

### Video engine (OBS)

![Settings: Video engine](img/en/14_param_moteur.png)

1. Choose **OBS**, enter the host (`127.0.0.1` if OBS runs on the same computer), port **4455** and the obs-websocket password.
2. Click **Connect**. The state becomes "Connected".
3. **Create overlay sources** adds the browser sources for lyrics, verse, lower third and logo to OBS.
4. **Create recommended scenes** creates the scenes Wide shot, Preacher, Choir, Split screen, Full-screen Bible, Lyrics overlay, Announcement, Standby.

The FFmpeg path can also be set here if automatic detection fails.

### Network and phones

![Settings: Network](img/en/15_param_reseau.png)

This page shows the **HTTPS address** to open on phones (for example `https://192.168.1.10:8751/cam/`) and lets you download the **local certificate authority**. Installing this certificate on phones avoids the browser security warning. Tips: a 5 GHz Wi-Fi dedicated to the control room, control computer on Ethernet.

### Backups

![Settings: Backups](img/en/16_param_sauvegardes.png)

**Back up now** creates a dated copy of the database in the `backups` folder. Do it after preparing an important service and before an update.

### Audit log

![Settings: Audit log](img/en/17_param_journal.png)

The audit log lists who did what and when (logins, projections, streams, deletions). It can be exported as CSV.

### Appearance and About

![Settings: Appearance](img/en/18_param_apparence.png)

Interface language and theme. The *About* page recalls the origin of the project, the installed version and the licences.

![About](img/en/19_a_propos.png)

## 6. Preparing a service

### Services (orders of service)

![Services](img/en/03_cultes.png)

1. **New service** or **Create from template**.
2. Add items: song, verse (free reference), media, announcement, free text, countdown, black, logo, video scene.
3. Drag and drop to reorder; add private notes and durations if you wish.
4. **Save as template** to reuse the structure on following Sundays.

### Songs

![Songs](img/en/05_chants.png)

- **New song**: title, author, language, tags, lyrics by section (`Verse 1`, `Chorus`, `Bridge`…) and projection order.
- **Import**: TXT, Markdown, CSV, OpenLyrics or PowerPoint (text) files. A preview shows the detected sections and errors before validation; duplicates are flagged.
- Fill in the **rights** (public domain, CCLI or other licence, author's permission). The **Usage report** lists the songs projected over a period, for your declarations.
- **Playlists**: group songs by theme or worship team. The star marks a favourite.

Markdown format recognised at import:

```
# Praise the Lord
## Verse 1
Praise the Lord, celebrate him
## Chorus
He is good, he is with us
## Order
V1, C, V1, C
```

### Bible

![Bible](img/en/04_bible.png)

- **Editions…**: import an authorised translation (USFM, USX, OSIS, JSON or CSV formats). No Bible text ships with the application; the "Demo" edition contains fictional text, only to test the layout.
- Type a reference (`Jn 3:16-18`, `John 3.16`, `Ps 23`) or words to search.
- Choose a **secondary edition** to compare two translations side by side.
- Chosen verses go to the **prepared list**; **History** and **Favourites** keep the passages already used.

### Media

![Media](img/en/06_medias.png)

Import images (JPG, PNG) and videos (MP4, WebM). A media item is projected like any other item: preview, then GO. Videos can loop.

## 7. During the service: projection

The **Preview / Live** panel is present on the Bible, Songs, Media and Control room pages.

| Button | Shortcut | Effect |
|---|---|---|
| **GO** | Space or F5 | Sends the preview to the audience screen |
| Black | B | Black screen (musicians keep the stage display) |
| Clear | C | Removes the text, keeps the background |
| Logo | L | Shows the church logo |
| Undo | Ctrl/Cmd+Shift+Z | Returns to the previous output |
| Lock | — | Prevents any change to the output |

**Bible**: <kbd>Enter</kbd> = preview, <kbd>Ctrl/Cmd+Enter</kbd> = project, <kbd>←</kbd> <kbd>→</kbd> = previous/next verse.

**Songs**: open the song then *Live song*: one click = preview, double-click = project, digits 1 to 9 = jump to a section, <kbd>PgUp</kbd> <kbd>PgDn</kbd> = navigate, <kbd>Enter</kbd> = GO. The next lines are sent automatically to the stage display.

**Services → Run**: follow the order of service; **Next** projects the next item according to its type. Each item goes from *ready* to *in progress* to *done*.

The **projection theme** selector (bottom of the panel) changes the layout of the audience screen (font, size, background, shadow). Themes are defined in *Settings → Church*.

## 8. Cameras and smartphones

![Cameras](img/en/07_cameras.png)

### Adding a smartphone

1. **Add a smartphone**: a **QR code** and a **6-character code** appear (valid for 10 minutes).
2. On the phone: scan the QR code (or open the HTTPS address and type the code), accept the certificate warning if the local authority is not installed, allow camera and microphone.
3. Choose the lens (front/back), the quality (720p or 1080p) and wait for approval.
4. On the computer, **approve** the phone and give it a name ("Choir", "Preacher"). It then appears in the source list.

Tips: keep the phone screen on and the app in the foreground; the microphone is muted by default (avoids echo if an audio desk exists); use a stable mount; plug in the charger.

### Using a camera in OBS

Each source has a **receiver address** (`#/camfeed/<id>`) to use as a *browser source* in OBS. The recommended scenes create one per camera. **Revoke** cuts a phone off immediately.

### Other sources

Also declare USB webcams, HDMI capture cards, IP cameras and screen shares so they can be referenced in scenes (the capture itself happens in OBS).

## 9. Video control room

![Control room](img/en/08_regie.png)
*The control room: sources on the left, Preview/Program in the centre, destinations and recording on the right, scenes and audio at the bottom.*

- **Scenes**: click = Preview (PVW), double-click or <kbd>F1</kbd>–<kbd>F8</kbd> = Program (PGM). **Cut** switches immediately; **Fade** uses the given duration (ms). <kbd>T</kbd> = *take* (Preview → Program).
- **Audience projection (independent)**: the audience screen is driven separately from the video program. You can, for example, stream the preacher on video while projecting a verse in the room.
- **Audio**: meters, gain, mute, sync delay, limiter, inclusion in the live mix. Values are always shown as text.
- **OBS overlays**: lyrics, verse, preacher / reference lower third, logo. Enable them from the control room; their content follows the projection automatically.
- **Multiview**: mosaic of all online cameras.

## 10. Recording

![Recordings](img/en/10_enregistrements.png)

- **REC** (control room) or *Recordings → Start*: after confirmation, a time-stamped MKV file is created. MKV survives power cuts.
- Disk space is monitored: warning under 20 GB, refusal under 2 GB.
- **Chapter** adds a marker; every scene change is logged (CSV export).
- When stopped, an **MP4** is produced automatically if FFmpeg is installed (the MKV is kept).
- Nothing is deleted without your explicit confirmation.

## 11. Streaming

![Streaming](img/en/09_diffusion.png)

### How it works

OBS sends **one stream** to Eyambastudio's local ingest; FFmpeg then relays that stream to **each destination** separately. A failing destination does not stop the others.

### Setting up

1. In OBS: *Settings → Stream → Service "Custom"*, server `rtmp://127.0.0.1:1935/live`, key = the **OBS stream key** shown (*Show key* then *Copy*).
2. **Add a destination**: platform, orientation (16:9 landscape or 9:16 portrait), profile (1080p30 by default), RTMP/RTMPS URL and key provided by the platform. The key is encrypted and **never shown again**.
3. Check the **estimated upload bitrate**: four streams at 5 Mbit/s ≈ 20 Mbit/s, before margin. Beyond your connection, lower the profiles or use a remote relay.

### Rehearse, then go live

- **Rehearsal mode** (checked by default): everything runs without publishing anything. Use it to test OBS, FFmpeg and the network.
- For a real live: untick rehearsal mode, **Start streaming**, confirm the list of destinations.
- Each destination shows its state: *ready*, *connecting*, *sending*, *error*, *reconnecting*, *stopped*, with its statistics.

> "Sending data" does not guarantee that the platform is publishing: check on the platform itself. If the Internet drops, projection and recording continue; destinations go to reconnecting.

## 12. Closing the service

1. Stop streaming.
2. Stop recording (wait for the MP4 to finish).
3. *Services → Finish*: technical report and exports.
4. *Settings → Backups → Back up now*.

## 13. Troubleshooting

| Symptom | Check |
|---|---|
| "Disconnected" in the top bar | Restart the application; logs in `logs/server.log` of the data folder |
| Black output window | Display role (*Settings → Displays*), "Black" state active, lock |
| Phone "cannot connect" | Same Wi-Fi, exact HTTPS address, certificate accepted, expired code (10 min), Windows Firewall |
| OBS unreachable | OBS running, WebSocket server enabled, port 4455, password |
| "FFmpeg not found" | Install FFmpeg or set its path in *Settings → Video engine*, then *Detect again* |
| Destination in error | URL and key, OBS is sending to the ingest, Internet connection |
| Forgotten password or username | “Forgot password?” link on the login screen, from the control-room computer (chapter 3) |

## 14. Security and data

- Hashed passwords (scrypt), local sessions, CSRF protection, five roles.
- Stream keys and OBS passwords are encrypted in a **vault** (AES-256-GCM; macOS keychain optional).
- Phones use HTTPS with a local certificate authority specific to the church.
- Audit log of all sensitive actions.
- No data leaves the computer, except the streams you start.

## 15. Appendices

### Keyboard shortcuts

| Key | Action |
|---|---|
| Ctrl/Cmd + 1 … 0 | Change page |
| Space / F5 | GO (projection) |
| B / C / L | Black / Clear / Logo |
| Ctrl/Cmd + Shift + Z | Undo the last projection |
| F1 … F8 | Scene to program |
| T | Take (Preview → Program) |
| R | Recording |
| ← → | Previous / next verse |
| 1 … 9 | Song section |

### Glossary

- **Preview / Program (PVW / PGM)**: what is being prepared / what is on air.
- **GO / Take**: send the preview live.
- **Ingest**: local entry point that receives the OBS stream.
- **Lower third**: text overlaid on the video.
- **Stage display**: screen for musicians and the preacher, showing the next lines.

### Licence and credits

Eyambastudio is released under the **AGPL-3.0-only** licence. OBS Studio (GPL-2.0) and FFmpeg (LGPL/GPL) are separate programs, not distributed with the application. Design: Mission Charismatique Les Affranchis — Mica Church. Development: Onesime Mbulayi.
