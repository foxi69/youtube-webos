<p align="center">
  <img src="screenshots/banner.svg" alt="YouTube Foxtended for LG webOS TVs" width="100%">
</p>

<p align="center">
  <a href="https://github.com/foxi69/youtube-webos/releases/latest"><img src="https://img.shields.io/github/v/release/foxi69/youtube-webos?style=for-the-badge&color=ff7a1a&label=release" alt="Latest release"></a>
  <a href="https://github.com/foxi69/youtube-webos/releases"><img src="https://img.shields.io/github/downloads/foxi69/youtube-webos/total?style=for-the-badge&color=2ea44f&label=downloads" alt="Downloads"></a>
  <a href="https://github.com/foxi69/youtube-webos/actions/workflows/main.yml"><img src="https://img.shields.io/github/actions/workflow/status/foxi69/youtube-webos/main.yml?branch=main&style=for-the-badge&label=build" alt="Build and test status"></a>
  <img src="https://img.shields.io/badge/webOS-3%20%E2%86%92%2026-a50034?style=for-the-badge" alt="webOS 3 to 26">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-444?style=for-the-badge" alt="License: GPL-3.0"></a>
  <a href="https://github.com/foxi69/youtube-webos"><img src="https://img.shields.io/github/stars/foxi69/youtube-webos?style=for-the-badge&color=f5c518" alt="Stars"></a>
  <a href="https://ko-fi.com/foxi69"><img src="https://img.shields.io/badge/Ko--fi-support-ff5e5b?style=for-the-badge&logo=ko-fi&logoColor=white" alt="Support on Ko-fi"></a>
</p>

<h3 align="center">YouTube Foxtended – The Ultimate Ad-Free YouTube App for LG TVs!</h3>

<p align="center">
  <b>Ad-free YouTube for LG webOS TVs</b> (2016 and newer), with SponsorBlock, DeArrow, Return YouTube Dislike, playback speed from webOS 4 on, a programmable remote, feed filters and a few dozen fixes to YouTube's TV app.
</p>

<p align="center">
  <a href="#-installation"><b>Install</b></a> ·
  <a href="#-troubleshooting"><b>Troubleshooting</b></a> ·
  <a href="#-features"><b>Features</b></a> ·
  <a href="#-remote-control"><b>Remote</b></a> ·
  <a href="#%EF%B8%8F-settings"><b>Settings</b></a> ·
  <a href="#-building"><b>Build</b></a> ·
  <a href="#-support"><b>Support</b></a>
</p>

---

## ✨ Highlights

<table>
  <tr>
    <td width="33%" valign="top">
      <h3>🚫 No ads</h3>
      A schema-based filter engine cleans Home, Search and Shorts, and drops QR-code, shop and "paid promotion" overlays during playback.
    </td>
    <td width="33%" valign="top">
      <h3>⏭️ SponsorBlock</h3>
      Every skip category, with its own colour on the seek bar. Auto, manual or seek-bar-only per category, and new segments are picked up while you watch.
    </td>
    <td width="33%" valign="top">
      <h3>🎮 Your remote, your rules</h3>
      All four colour buttons and 0-9 can run any action: playback speed, Sleep Timer, Audio-Only, Jump to Live, chapters, subtitles and more. Magic Remote wheel seeks.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>🌍 Your subtitle language</h3>
      Auto-translated subtitles in about 30 languages, Hungarian included, where the TV app normally offers about 16. Original audio in place of dubbed tracks.
    </td>
    <td valign="top">
      <h3>🖤 OLED care</h3>
      A black overlay on 🟥 Red while the audio plays, a true-black UI, Audio-Only Mode and adjustable UI brightness.
    </td>
    <td valign="top">
      <h3>🧹 A cleaner feed</h3>
      Hide watched, short, old and repeated videos, blocked channels, title keywords, Mixes, Shorts, live and members-only videos. DeArrow replaces clickbait titles and thumbnails.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>⏩ Playback speed</h3>
      0.25× to 2× with the pitch kept, on webOS 4 and newer: older TVs included, where YouTube's own app offers no speed control.
    </td>
    <td valign="top">
      <h3>📋 A video queue</h3>
      "Add to queue" in the long-press menu of any video (More Options in the Long-Press Menu): the queued videos play one after another, and a Queue row under the player shows them.
    </td>
    <td valign="top">
      <h3>🔔 Updates on the TV</h3>
      The app checks for new releases and shows what is new after an update. With the Homebrew Channel, updating is one button.
    </td>
  </tr>
</table>

<p align="center">
  <img src="screenshots/themes.png" alt="Panel themes: Fox, Blue, Red, and Fox with OLED-Care Mode" width="100%">
  <br><sub>Three panel themes (<b>Fox</b>, <b>Blue</b>, <b>Red</b>), and any of them in true black with OLED-Care Mode.</sub>
</p>

<p align="center">
  <img src="screenshots/seekbar.png" alt="The seek bar of a video with its chapters, and SponsorBlock segments marked in their own colours" width="100%">
  <br><sub>SponsorBlock segments on the seek bar, each category in its own colour, between the video's chapters.</sub>
</p>

## 📦 Installation

> [!IMPORTANT]
> Uninstall the official YouTube app first.

**1. Pick the package for your TV** from the [**Releases**](https://github.com/foxi69/youtube-webos/releases/latest) page:

| File | TVs |
|---|---|
| `youtube.leanback.v4_<version>_all_webOS22+.ipk` | **webOS 22 and newer** (2022+ TVs, webOS 26 included). Lighter and faster; use this when your TV supports it. |
| `youtube.leanback.v4_<version>_all.ipk` | **webOS 3-6** (2016-2021 TVs). Also runs on newer TVs. |
| `io.github.foxi69.foxtended_<version>_all.ipk` | **A separate app**, made for webosbrew's default repository (webOS 3 and newer). It installs beside the two above, with its own sign-in and settings, and is not an update of them. |

webOS 1 and 2 (2014-2015 TVs) are not supported by this build.

**2. Install it** in one of three ways:

> [!TIP]
> New to installing apps outside LG's store? You need the **Homebrew Channel**: on a rootable TV see
> [webosbrew's rooting guide](https://www.webosbrew.org/rooting/), on any other TV use LG's
> [Developer Mode app](https://www.webosbrew.org/devmode/) (no root needed; LG's developer session has to be extended now and then, see the guide).

- 🍺 **[webOS Homebrew Channel](https://github.com/webosbrew/webos-homebrew-channel)** (recommended): add the repo link for your TV. It then offers each new release: press **Update** on this app's entry.

  | TVs | Repo link |
  |---|---|
  | webOS 22 and newer | `https://raw.githubusercontent.com/foxi69/youtube-webos/main/repo-webos22.json` |
  | webOS 3-6 (or any TV) | `https://raw.githubusercontent.com/foxi69/youtube-webos/main/repo.json` |

  Add only one of them: both builds install as the same app, and Homebrew Channel offers the update from the link
  you added. Any other entry with the same app id replaces this build when you press its Update button. That
  includes "YouTube AdFree" in the default repository, an older build (0.5.3), and other forks' repo links.
- 💻 **[Device Manager app](https://github.com/webosbrew/dev-manager-desktop)**: install the downloaded `.ipk`.
- ⌨️ **[webOS TV CLI tools](https://webostv.developer.lge.com/develop/tools/cli-installation)**:
  `ares-install youtube...ipk` (see [Development TV setup](#development-tv-setup)).

**Updating:** with the repo link added, press **Update** on this app's entry in the Homebrew Channel. The app's own **Update** button needs a TV that lets the app reach the Homebrew Channel, which webOS 25 and newer do not. On a pre-release, the Homebrew Channel's **Update** would take you back to the older full release. Without the Homebrew Channel, install the new `.ipk` the same way as the first one.

## 🩺 Troubleshooting

| Problem | What to do |
|---|---|
| It asks who is watching at every start | Turn on **Bypass Nag Screens** and **Auto Login** on the Interface tab. |
| An update took you back to an older version | Another Homebrew Channel entry with the same app id was updated (see the note under [Installation](#-installation)). Keep only this repo's link and install the latest release again. |
| The app's own **Update** button does nothing | webOS 25 and newer do not let the app reach the Homebrew Channel. Update from the Homebrew Channel instead. |
| Installing fails on webOS 26 with "permission denied" | Update the [Device Manager app](https://github.com/webosbrew/dev-manager-desktop) to 1.99.20 or newer, or install with the [webOS TV CLI tools](https://webostv.developer.lge.com/develop/tools/cli-installation). |
| The app is gone, or will not start (TV in Developer Mode) | LG's developer session ran out. Extend it in the Developer Mode app, see [webosbrew's guide](https://www.webosbrew.org/devmode/), then install the app again if it is gone. |
| A filter has no effect, or is greyed out | All filters except AI Videos' *Mark* need **Ad Blocking** on. |
| A video stays at 1× | On webOS 4-6 and 22 only videos with AAC audio change speed. webOS 3 has no speed control. |
| Casting from a phone does not work | Turn off **Block webOS Cast Service** on the Interface tab and try again. If the app starts freezing after that, turn it back on. |
| A cast plays without this app's features (webOS 26) | On webOS 26 the TV's built-in Chromecast plays the cast itself and closes this app. To cast into this app, link the phone with a TV code: in the app open YouTube's settings → **Link with TV code**, then on the phone YouTube → Settings → **Watch on TV** → **Enter TV code**, and cast to that TV. |
| Playback stops at 1:00 with a QR code (mostly webOS 6, LG C1) | A change on YouTube's servers; no fix is known yet. Follow [#104](https://github.com/foxi69/youtube-webos/issues/104). |
| Typing on a USB or Bluetooth keyboard does nothing (seen on webOS 25 and 26, possible on older ones) | webOS does not pass a keyboard's letters to an app that runs in the mode this one needs (`netcast`); digits and arrows do arrive. The official YouTube app was reported to do the same. Use the on-screen keyboard; see [#115](https://github.com/foxi69/youtube-webos/issues/115). |
| Voice search does not work (webOS 26) | Voice search does not work on webOS 26. This is a known issue; no fix is known yet. |

**Reporting a bug:** open a [bug report](https://github.com/foxi69/youtube-webos/issues/new?template=bug_report.yml).
It asks for the app version, the package (webOS 22+ or legacy), the webOS version (TV Settings → General → About
This TV) and the steps that make it happen. A photo or phone video of the screen helps the most. Before you send it,
check that the official YouTube app is uninstalled, and that it still happens after closing the app fully and
starting it again.

## 🧰 Features

Everything below is in the app. Ad blocking and SponsorBlock are on from the start; most of the rest is switched on
in the [settings](#%EF%B8%8F-settings).

**Ads and feeds**
- Ad blocking with a schema-based filter engine: cleaner Home, Search and Shorts, and no QR-code, shop or
  "Includes paid promotion" overlays during playback.
- Filters for Shorts, live, upcoming, members-only and AI videos, Mixes, the "Most Relevant" shelf, Top Live Games,
  recommendations under the player, watched videos, videos shorter than a set length or older than a set age,
  repeated videos, blocked channels and title keywords.
- Search filters: upload date, duration, type (videos, channels, playlists, movies) and 4K, HDR, live or subtitles.
- [DeArrow](https://dearrow.ajay.app/) community titles and thumbnails in place of clickbait, with title formatting;
  original, untranslated titles; [Return YouTube Dislike](https://returnyoutubedislike.com/) in the description.

**[SponsorBlock](https://sponsor.ajay.app/)**
- Every category, Highlight and muted segments included, each in its own colour on the seek bar.
- Auto Skip, Manual Skip (with a Skip button), Show in Seek Bar or Disable per category; Blue takes an auto skip back.
- New segments picked up while you watch, community chapters on videos without chapters, a minimum segment length,
  channels never skipped on, and the time skipping has saved you.

**Playback**
- Force Max Quality, or the best quality up to a limit, without YouTube's AI-upscaled qualities; Force Video Codec.
- Playback speed from 0.25× to 2× with the pitch kept, on webOS 4 and newer, older TVs included; Remember Playback
  Speed and one-press speed keys.
- Video Zoom: Fit, or Fill to crop the black bars around a 4:3 video.
- A video queue from the long-press menu, Repeat Video, a chapter list, Jump to Live, Sleep Timer and Audio-Only Mode.
- Remaining time and end time, the video's quality under its title, and YouTube's "most replayed" graph above the
  seek bar.

**Subtitles and audio**
- Auto-translated subtitles in about 30 languages, and a choice of subtitles at the start of a video.
- Subtitle Look (text colour, outline, background, opacity), position and delay.
- The original audio in place of dubbed tracks.

**Remote control**
- Any of about 30 actions on the four colour buttons and 0-9.
- Magic Remote wheel seeking, a Left/Right seek step, and a 🦊 button for remotes without colour buttons.
- More entries in a video's long-press menu: Add to queue, Block channel, Not interested, Don't recommend channel.
- Typing in search with a USB or Bluetooth keyboard, on TVs that pass its letters to the app (webOS 25 and 26 do not).

**Look**
- Fox, Blue and Red panel themes; OLED-Care Mode (true-black UI) and an OLED black overlay on Red; UI Brightness.
- New Liquid Glass UI, a clock with the date and the time watched, and Stats for nerds as a see-through, rounded panel.
- Thumbnail Size for more tiles in a row, Keep the Focused Row's Size, Scroll Long Titles, Hide Left Menu Entries,
  Start Page and the YouTube logo style.
- Tile previews: Fix Black Tile Previews for TVs that play them over a black tile, previews on playlist rows, with or
  without sound, and opened full screen without reloading.

**Accounts and the app**
- No nag screens or "Are you still watching?", Auto Login, and separate settings for each account on the TV.
- An update check with What's New after an update, Reset All Settings, and Clear YouTube's Player Data for a TV stuck
  at low resolutions.
- Settings kept twice on the TV, so they survive YouTube emptying its storage.
- webOS 3 to 26 (2016 and newer LG TVs), with a lighter package for webOS 22 and newer.

<p align="center">
  <img src="screenshots/fork-trail.svg" alt="Fox paw prints walking through the last three releases" width="100%">
</p>

What changed in each release, with credits for every change ported from another fork: [CHANGELOG.md](CHANGELOG.md)
and the [Releases](https://github.com/foxi69/youtube-webos/releases) page.

## 🎮 Remote control

<p align="center">
  <img src="screenshots/remote.svg" alt="A remote control pressing the red, green, yellow and blue buttons, and the TV showing what each one does" width="100%">
</p>

| Button | Default | Notes |
|---|---|---|
| 🟩 Green | Open/close the settings | If no button is set to *Open/Close Settings*, Green is forced back to it. |
| 🟥 Red | OLED black overlay | Blacks out the screen while audio plays. Notifications stay visible and the clock is hidden. |
| 🟨 Yellow | *None* (YouTube's own search) | Can be set to any action, see below. While it is *None*, YouTube's search binding keeps working. |
| 🟦 Blue | SponsorBlock manual skip / jump to highlight | |
| 5 | Skip to next chapter | |
| 0-4, 6-9 | *None* | Can be set to any action. |
| Back | Closes the settings panel | Otherwise YouTube's normal Back. Holding it to close the panel does not also go back a page. |
| Left / Right | YouTube's own | With *Left/Right Seek Step* set, they seek by that step while the player controls are hidden. |
| Hold OK on a video | YouTube's menu | With *More Options in the Long-Press Menu* on, it also offers "Add to queue", "Block channel", "Not interested" and "Don't recommend channel". |
| Magic Remote wheel | Scrolls | With *Scroll Wheel Seeks* on, each notch on the focused progress bar seeks 10 s. |
| Magic Remote pointer | Shows a 🦊 button | Moving the pointer shows a fox button in the top-right corner that opens and closes the settings, for remotes without colour buttons. |

Every coloured button and number key can be set to any of these actions on the **Shortcuts** tab:

- **Playback:** Play/Pause, Fast Forward (Burst), Rewind (Burst), Skip to Next / Previous Chapter,
  **Show Chapters** (a list of the video's chapters with their start times, the one playing marked: Up/Down
  or the wheel to move, OK or a click to jump to one, Back to close; on a video with none, SponsorBlock's community chapters with
  *Use Community Chapters* on), **Jump to Live** (back to the live edge of a live stream), Playback Speed +, Playback Speed -, Playback Speed
  Reset (1x), **Toggle Speed (1x / Last)** (from 1× to the last other speed, 1.5× before any, and back),
  **Playback Speed 1.25x / 1.5x / 1.75x / 2x** (straight to that speed; pressed again at it, back to 1×),
  **Repeat Video** (the video starts again at its end instead of going on to the next one; ends with
  that video; not on live streams or videos of 1.2 s or less)
- **SponsorBlock:** Manual Skip / Jump to Highlight (just after an auto skip, it takes the skip back), Skip to Last
  SponsorBlock Segment, **Never Skip on This Channel** (the channel playing goes on the list, or off it)
- **Panels:** Toggle Subtitles, Toggle Comments, Toggle Description, Save / Watch Later, **Like Video** (the
  thumbs-up under the player; pressed again, the like is taken back)
- **Screen:** Toggle OLED Black Overlay, **Video Zoom (Fit / Fill)** (switches the Video Zoom setting), **Toggle Audio-Only Mode** (hides the picture and keeps the sound; ends
  when you leave the video), **Sleep Timer** (each press steps 15/30/60/90/120 min, then off; pauses the video
  when it runs out)
- **App:** Open/Close Settings, Refresh Page, Play Next in Queue, Clear Queue, **Open Long-Press Menu** (the
  menu a held OK opens on the focused video, for phone remotes that cannot hold a key)

Holding a key that runs a seek keeps seeking; holding any other bound key runs it once and is not passed on
to YouTube. A USB or Bluetooth keyboard can type in the search page if the TV passes its
letters to the app; webOS 25 and 26 do not (see *Type in Search with a Keyboard*).

## ⚙️ Settings

Open the panel with 🟩 **Green**, or with the 🦊 button the Magic Remote pointer shows. It has seven tabs; pick a
theme with **UI Theme** on the Interface tab, or click the fox in the panel header. Defaults are in the right-hand
column. A setting marked *webOS 25* appears on webOS 25 and newer.

<p align="center">
  <img src="screenshots/settings-tour.svg" alt="The settings panel going through its seven tabs: Filters, Player, Interface, SponsorBlock, Shortcuts, UI Tweaks and About" width="100%">
</p>

<details>
<summary><b>🚫 Filters</b>: ad blocking and what the feeds show</summary>
<br>
<p align="center"><img src="screenshots/tab-1-filters.png" alt="Filters tab" width="480"></p>

| Setting | Default |
|---|---|
| Ad Blocking | On |
| Reduce Telemetry & Tracking | Off |
| Remove Shorts (Global) | Off |
| Remove Live Videos (Global) | Off |
| Remove Top Live Games | Off |
| Remove "Most Relevant" Shelf | Off |
| Remove Upcoming Videos | Off |
| Remove Members-Only Videos | Off |
| Remove Mixes (YouTube's generated Mix playlists; YouTube Music albums and charts stay) | Off |
| AI Videos (labelled "AI" by YouTube): Show, Mark (an "AI" badge on their tiles; works without Ad Blocking), Remove (from the second time a video is listed; not on playlist pages) | Show |
| Hide Recommended Videos Under the Player (the row of a playlist you play stays) | Off |
| Hide Watched Videos (90%+; not in History, Library, playlists) | Off |
| Hide Videos Shorter Than (1, 2, 3, 5, 10, 20 min) | Off |
| Hide Videos Older Than (1 week, 1, 3, 6 months, 1, 2 years) | Off |
| Hide Repeated Videos (a video only the first time it shows on a page) | Off |
| Blocked Channels | Empty |
| Hide Videos Whose Title Contains | Empty |

All filters except Ad Blocking and AI Videos' Mark need Ad Blocking on. The two lists are edited with a text box: type, then OK; select
an entry to remove it. On webOS 26 letters cannot be typed there: the TV's keyboard does not open in the app, and a USB or Bluetooth
one's letters do not reach it ([#115](https://github.com/foxi69/youtube-webos/issues/115)). Channels can still be blocked without typing:
with *Block the Channel of This Video* in the settings while one plays, or with "Block channel" in the long-press menu (*More Options in
the Long-Press Menu*).

**Hide Videos Older Than** reads the "2 years ago" on the tile. On webOS 6 and newer it works in any language
YouTube is set to; on webOS 3-5 in English, Hungarian, German, Spanish, French, Italian, Portuguese, Dutch, Polish,
Russian, Ukrainian, Turkish, Chinese, Japanese and Korean. A video as old as the setting goes too ("1 year ago" at a
year), and one without a readable date stays. It and Hide Repeated Videos leave the history, the library, playlists
and search alone.
</details>

<details>
<summary><b>▶️ Player</b>: quality, codec, subtitles, audio, seeking</summary>
<br>
<p align="center"><img src="screenshots/tab-2-player.png" alt="Player tab" width="480"></p>

| Setting | Default |
|---|---|
| Force Max Quality (Off, Max, Up to 2160p, 1440p, 1080p, 720p, 480p) | Off |
| Skip AI-Upscaled Qualities | On |
| Show Video Quality (Off, At Start, Under Title, Both) | Off |
| Force Video Codec (Auto, AV1, VP9, AVC, HEVC, Avoid AV1) | Auto |
| Playback Speed Control (webOS 4 and newer; on webOS 4-6 and 22 with AAC audio only) | On |
| Remember Playback Speed | Off |
| Auto-Translate Subtitles (pick a language) | Off |
| Subtitles When a Video Starts (YouTube's Choice, Off, Translated: only the Auto-Translate Subtitles language) | YouTube's Choice |
| Video Zoom (Fit, Fill: crops the picture to fill the screen, for a 4:3 video or another shape than the screen; bars inside a 16:9 video stay, bars inside a 4:3 one may be cropped; not on Shorts; tested on webOS 26, an older TV may keep the bars) | Fit |
| Subtitle Position (Default, Higher, Highest) | Default |
| Subtitle Delay (0.25 to 2 s earlier or later) | Off |
| Subtitle Text Colour (White, Light Grey, Grey, Dark Grey, Yellow, Orange, Red, Light Red) | YouTube's Default |
| Subtitle Outline (soft, sharp, bold) | YouTube's Default |
| Subtitle Background (None, Black 50%, 75%, 100%) | YouTube's Default |
| Subtitle Opacity (100% to 5%) | 100% |
| Prefer Original Audio over Dubbed | Off |
| Audio-Only Mode Streams Audio Only | Off |
| Show Remaining Time / End Time (Remaining, End Time, Both) | Off |
| Show Most Replayed Graph Above the Seek Bar | Off |
| Hide Endcards | Off |
| Hide the Ask, Super Thanks and Shopping Buttons (in the player; from the next video on) | Off |
| Open Comments at the End of a Video (with autoplay off) | Off |
| Shrink the Video Beside Menus (it plays on beside the comments, Save, description and settings menus, not behind them) | Off |
| Magic Remote: Scroll Wheel Seeks on Progress Bar | Off |
| Left/Right Seek Step (5, 10, 15, 30, 60 s) | YouTube's default |
| Return YouTube Dislike | Off |

**Auto-Translate Subtitles** offers about 30 languages: Hungarian, English, German, Spanish, French, Italian,
Portuguese, Dutch, Polish, Czech, Slovak, Romanian, Croatian, Serbian, Slovenian, Bulgarian, Greek, Turkish,
Ukrainian, Russian, Swedish, Danish, Finnish, Norwegian, Arabic, Hindi, Indonesian, Vietnamese, Thai, Japanese,
Korean and Chinese. The chosen language is pinned to the top of the subtitle menu; if the video has no subtitle in
it, a "*Language* (auto-translated)" track is added, translated by YouTube's own servers.

**Playback Speed Control** unlocks YouTube's Speed menu: 0.25× to 2× with the pitch kept.
- Every launch starts at 1×. With **Remember Playback Speed** on, it starts at the speed last set; a live stream
  still plays at 1×.
- Off 1×, a video with surround audio plays in stereo.
- webOS 4-6 and 22 have no WebCodecs, so the audio is decoded the older way, which works with **AAC audio only**:
  off 1× the video plays its AAC track, and a video without one stays at 1×.
- Not on webOS 3.

**Force Max Quality** plays the best quality the video has. With *Up to*, it plays the best up to that size:
- The bigger qualities are left out, so YouTube's own adaptive stream stays under the limit too. A landscape video
  counts by its 16:9 height, a vertical one by its short side.
- A change applies at once, to the playing video too. Raised above the limit the video loaded under, the video is
  loaded again where it is; a paused one when it plays on.
- It is no hard limit: a video with nothing that small (Up to 480p on a video of 720p and 1080p) keeps all its
  qualities, rather than play no picture.

**Skip AI-Upscaled Qualities** leaves out YouTube's "Super resolution" qualities, upscaled from a smaller video by
AI. With an *Up to* limit too, the limit wins: when only upscaled qualities fit under it, those stay.

The subtitle style picked in YouTube's own settings is kept: YouTube gives it an expiry date, and lost it whenever
its storage was emptied. A **Subtitle Look** choice other than *YouTube's Default* overrides that style; set it back
to *YouTube's Default* to use YouTube's own settings again.

Return YouTube Dislike sends the id of every video you open to returnyoutubedislikeapi.com.
</details>

<details>
<summary><b>🖥️ Interface</b>: theme, login, thumbnails, original titles, clock</summary>
<br>
<p align="center"><img src="screenshots/tab-3-interface.png" alt="Interface tab" width="480"></p>

| Setting | Default |
|---|---|
| UI Theme (Fox, Blue, Red) | Fox |
| Bypass Nag Screens (also "Are you still watching?") | On |
| Auto Login (off: always ask who is watching; needs Bypass Nag Screens) | On |
| Separate Settings for Each Account | Off |
| Max Thumbnail Quality (Off, Original, Fast, Smooth (SD)) | Off |
| Show Original Titles (Not Translated): video titles as their uploader wrote them, where YouTube shows them translated | Off |
| YouTube Logo (Default, Premium, Hidden) | Default |
| Clock in UI (Off, Time, Date and Time, Day, Date and Time, Full Day, Date and Time) | Off |
| Keep the Clock On During Playback | Off |
| Show Watch Time With the Clock | Off |
| Clock Background (Glass: see-through dark grey, Faint: the old, almost clear box) | Glass |
| OLED-Care Mode (True Black UI) | Off |
| Disable Notifications | Off |
| Type in Search with a Keyboard (a USB or Bluetooth one; not on webOS 25 and 26, maybe not on older ones) | On |
| Search: Upload Date (Any Time, Last Hour, Today, This Week, This Month, This Year) | Any Time |
| Search: Duration (Any, Under 4 min, 4-20 min, Over 20 min) | Any |
| Search: Type (Any, Videos, Channels, Playlists, Movies) | Any |
| Search: Only (Any, 4K, HDR, Live, Subtitles) | Any |
| Settings Button for the Pointer | On |
| Disable Animations | Off |
| Keep App Open When Paused | Off |
| Block webOS Cast Service (*webOS 25*) | On |

**Separate Settings for Each Account**: each YouTube account on the TV keeps its own settings, and the ones that
belong to the TV (the codec, say) stay shared. Guest mode starts from the defaults every time, and a guest's changes
to them are not kept. On the account selector the panel does not open: choose an account first.
</details>

<details>
<summary><b>⏭️ SponsorBlock</b>: what to skip, and how</summary>
<br>
<p align="center"><img src="screenshots/tab-4-sponsorblock.png" alt="SponsorBlock tab" width="480"></p>

| Setting | Default |
|---|---|
| SponsorBlock | On |
| Sponsor, Intermission/Intro, Endcards/Credits, Interaction Reminder, Self Promotion, Non-Music Section | Auto Skip |
| Preview/Recap, Filler/Tangents, Hook/Greetings | Show in Seek Bar |
| Highlight (Auto Skip to Start, Ask, Show in Seek Bar, Disable) | Show in Seek Bar |
| Allow segments that mute audio | Off |
| Periodically Check for New Segments | On |
| Skip Segments Once | Off |
| Show an icon when a video is entirely an advertisement | Off |
| Show time with skips removed | Off |
| Ignore Segments Shorter Than (1, 2, 3, 5, 10 s) | Off |
| Use Community Chapters When a Video Has None | On |
| Count My Skips on SponsorBlock | Off |
| Never Skip on These Channels | Empty |

Each category can be set to Auto Skip, Manual Skip, Show in Seek Bar or Disable, and has its own colour. Blue
within 8 s of an auto skip takes it back. The bottom of the tab shows the time skipping has saved. **Count My Skips
on SponsorBlock** tells sponsor.ajay.app which segments were skipped (their ids only), as SponsorBlock's own
extension does.
</details>

<details>
<summary><b>🎮 Shortcuts</b>: what each button does</summary>
<br>
<p align="center"><img src="screenshots/tab-5-shortcuts.png" alt="Shortcuts tab" width="480"></p>

| Key | Default |
|---|---|
| 🟥 Red | Toggle OLED Black Overlay |
| 🟩 Green | Open/Close Settings |
| 🟨 Yellow | None (YouTube's search) |
| 🟦 Blue | Manual Skip / Jump to Highlight |
| 5 | Skip to Next Chapter |
| 0-4, 6-9 | None |

The actions each key can take are listed under [Remote control](#-remote-control).
</details>

<details>
<summary><b>🎨 UI Tweaks</b>: previews, menu, start page, DeArrow</summary>
<br>
<p align="center"><img src="screenshots/tab-6-ui-tweaks.png" alt="UI Tweaks tab" width="480"></p>

| Setting | Default |
|---|---|
| Video shelf opacity (needs OLED-Care Mode) | 100% |
| UI Brightness (dims menus and thumbnails, never the video) | 100% |
| Video Previews (Default, Off, Without sound, With sound; Off and the sound ones set YouTube's own setting) | Default |
| Open Playing Previews Without Reloading (OK on a playing preview carries it on, full screen) | Off |
| Previews Open the Video (a preview left playing opens its video after about 40 s; with Force Max Quality on, usually loaded again at that quality; carried on with Open Playing Previews Without Reloading on; off, a channel page's header buttons play no preview, as YouTube opens its video 8 s into one; applies to what loads after the change: restart the app for a page already shown, though a guest with Separate Settings for Each Account on loses the change at a restart) | Off |
| Previews on Playlist Rows (Watch Later and other playlists; webOS 25 plays them behind the page, heard, not seen; applies to rows loaded after the change: restart the app for a playlist already opened, though a guest with Separate Settings for Each Account on loses the change at a restart) | Off |
| Fix Black Tile Previews (for a preview that plays its sound over a black tile; no change where the picture shows anyway; always on with OLED-Care Mode) | On |
| Fit Page Beside Open Menu | Off |
| Remove Black Text Boxes | On |
| New Liquid Glass UI | Off |
| Start Page (Home, Subscriptions, Library, History) | Home |
| More Options in the Long-Press Menu | Off |
| Thumbnail Size (100% to 60%: smaller tiles on Home, the other browse pages and Search, so more fit in a row; webOS 6 and newer) | 100% |
| Thumbnail Text Size (With Thumbnails, Full Size: the text stays as big as at 100%, with more room between the rows; no effect at 100%) | With Thumbnails |
| Keep the Focused Row's Size (Home's focused row is not drawn bigger; applies to rows loaded after the change: restart the app for a Home page already shown) | Off |
| Scroll Long Titles (a cut title scrolls up in its box once the tile has been focused for 2 seconds) | Off |
| Hide Left Menu Entries (a switch per entry: Search, Subscriptions, Music, Gaming...) | None hidden |
| DeArrow | Off |
| Show the DeArrow Logo on Crowdsourced Titles/Thumbnails | On |
| Crowdsourced Titles | On |
| Casual Mode: Keep Titles Voted Fine | Off |
| Title Formatting (Disabled, Title Case; on the webOS 22+ package also Sentence case, lower case, First letter uppercase, Capitalize Words) | Title Case on an English TV, else Disabled |
| Remove Emojis and Fancy Text | On |
| Crowdsourced Thumbnails | On |
| Without a Crowdsourced Thumbnail (Random Frame, Start/Middle/End Frame, Original, Blank) | Random Frame |

**Fit Page Beside Open Menu**: while the left menu is open, YouTube slides the page right and its right side leaves
the screen; with this option the page shrinks to fit beside the menu instead. It needs webOS 5 or newer; on webOS 3
and 4 the switch is not shown. **Show Original Titles** (Interface)
asks YouTube's own oEmbed (youtube.com) once per video shown, nothing else; with DeArrow on, its crowdsourced title
still comes first and the original is formatted as Title Formatting says. DeArrow asks sponsor.ajay.app by hash
prefix, like SponsorBlock; a thumbnail it shows (and the random frame's time) is asked for by the video's id. The
Start Page is not used on a launch into a video. **Hide Left Menu Entries** lists the menu's fixed entries, not the
subscribed channels or Home, once YouTube has loaded the menu; a ticked one is gone from the next start of the app.
</details>

<details>
<summary><b>ℹ️ About</b>: version, updates, reset, support</summary>
<br>
<p align="center"><img src="screenshots/tab-7-about.png" alt="About tab" width="480"></p>

| Setting | Default |
|---|---|
| Check for Updates | On |
| Show What's New After an Update | On |

The tab shows the version and has a **Check for Updates Now** button.

**Reset All Settings** needs a second press within a few seconds. It puts every setting back to its default, apart
from Separate Settings for Each Account itself and SponsorBlock's time saved. With Separate Settings for Each Account
on, it resets this account's settings and the ones the whole TV shares; the other accounts keep theirs.

**Clear YouTube's Player Data** (also two presses) is for a TV that gets only low resolutions or buffers until the app
is reinstalled. It clears what YouTube keeps about its player and the TV (bandwidth estimate, quality cap, video
server, visitor id) and restarts the app; this app's settings and the signed-in accounts stay. YouTube's server
cookies stay too, so it may not help as much as a reinstall.

**Support** has the Ko-fi and project pages as QR codes. The settings are kept twice on the TV: when YouTube empties
its storage, the app takes them back from the second copy at its next start.
</details>

## 🚀 Autostart

To start the app automatically, run this via SSH or Telnet:

```sh
luna-send-pub -n 1 'luna://com.webos.service.eim/addDevice' '{"appId":"youtube.leanback.v4","pigImage":"","mvpdIcon":""}'
```

"YouTube" then appears as an input next to HDMI and Live TV. If it was the last selected input, it starts when the
TV is turned on. It also starts much faster, because it keeps running in the background; the cost is somewhat
higher idle memory use, which is barely noticeable in practice. If the TV is not online yet when the app starts,
the app waits and opens YouTube by itself once the network is up.

To turn autostart off:

```sh
luna-send-pub -n 1 'luna://com.webos.service.eim/deleteDevice' '{"appId":"youtube.leanback.v4"}'
```

## 🔨 Building

```sh
git clone https://github.com/foxi69/youtube-webos.git
cd youtube-webos
npm install                                  # again only when package.json changes

npm run build && npm run package             # legacy build (webOS 3 and newer)
npm run build:modern && npm run package      # webOS 22+ build (lighter)
```

Both commands create `dist/youtube.leanback.v4_<version>_all.ipk`. Rename the webOS 22+ one to
`..._all_webOS22+.ipk` if you keep both. On Windows, `build-local.cmd` and `build-local modern.cmd` do all of it.

`npm test` runs the checks in `bench/`.

<details>
<summary id="development-tv-setup"><b>Development TV setup</b></summary>

These instructions use the [webOS CLI tools](https://github.com/webos-tools/cli). See
<https://webostv.developer.lge.com/develop/tools/cli-introduction> for more information.

**With the Developer Mode app** (partially based on
<https://webostv.developer.lge.com/develop/getting-started/developer-mode-app>):

- Install the Developer Mode app from the Content Store and enable Developer Mode.
- Enable the key server and download the TV's private key: `http://TV_IP:9991/webos_rsa`.
  Save the key under `~/.ssh` (or `%USERPROFILE%\.ssh` on Windows).
- Configure the device with `ares-setup-device` (replace `-a` with `-m` if a device named `webos` is already
  configured). `PASSPHRASE` is the 6-character passphrase shown in the Developer Mode app; the `privatekey` path
  is relative to `~/.ssh`.

```sh
ares-setup-device -a webos -i "username=prisoner" -i "privatekey=webos_rsa" -i "passphrase=PASSPHRASE" -i "host=TV_IP" -i "port=9922" -i "default=true"
```

**With Homebrew Channel / root:**

- Enable SSH in the Homebrew Channel app.
- Generate an SSH key on the development machine (`ssh-keygen -t rsa`) and copy the private key (`id_rsa`) to
  `~/.ssh` (or `%USERPROFILE%\.ssh` on Windows).
- Append the public key (`id_rsa.pub`) to `/home/root/.ssh/authorized_keys` on the TV.
- Configure the device with `ares-setup-device`; the `privatekey` path is relative to `~/.ssh`.

```sh
ares-setup-device -a webos -i "username=root" -i "privatekey=id_rsa" -i "passphrase=SSH_KEY_PASSPHRASE" -i "host=TV_IP" -i "port=22" -i "default=true"
```

**Deploying and launching:**

```sh
npm run deploy    # install the built package on the configured TV
npm run launch    # start it
npm run launch -- -p '{"contentTarget":"v=F8PGWLvn1mQ"}'   # start straight into a video
```
</details>

<details>
<summary><b>For maintainers: releases, fork watch</b></summary>

### Releases

Releases are drafted automatically and published only after a test on the TV:

1. Every push to `main` runs [Draft release](.github/workflows/release.yml). It builds both `.ipk` files and puts
   them in a **draft** release `v<version>`, with [`.github/release-notes.md`](.github/release-notes.md) and the
   CHANGELOG as release notes. Drafts are visible only to the repository's owner and collaborators.
2. Download the `.ipk` from the draft on the [Releases](https://github.com/foxi69/youtube-webos/releases) page and
   install it on the TV.
3. If it works, open the draft and press **Publish release**. A full release creates the tag and runs
   [Update Homebrew Repository](.github/workflows/build_repo.yml), which points `repo.json` (legacy) and
   `repo-webos22.json` (webOS 22+) at the new release, so Homebrew Channel offers the update. It also writes the
   release's version into `package.json`, `package-lock.json` and `assets/appinfo.json` on `main`, so a local build
   shows it, and moves the version flags of `screenshots/fork-trail.svg` on to the last three releases
   ([`tools/release-bump.cjs`](tools/release-bump.cjs)). None of them moves back for a release older than what
   `main` has. Tick **Set as a pre-release** first to let testers download it while the Homebrew repository and
   `main` stay on the latest full release.

**Version rule:** the draft takes the version in `package.json` while that is not published yet, so raising it by
hand wins. Otherwise later pushes refresh the highest published release if it is a pre-release, or else the open
draft; with neither, a new draft starts one patch above the highest published release (0.8.8 -> 0.8.9). A draft's
build writes its version into `package.json` and `appinfo.json` on the runner only; `main` takes it when the release
is published as a full release (step 3). Drafts of other versions are deleted.

### New work on other forks

The [Fork watch](.github/workflows/fork-watch.yml) workflow runs every day. It checks the fork tree of
FriedChickenButt, webosbrew and NicholasBly (forks of forks included, as deep as they go), and the pull requests and
new issues on those three repositories. When it finds new work, it opens an issue labelled `fork-watch` with links to it. These are only
suggestions: nothing is merged. It leaves out commits NicholasBly already has, bot commits, commits that change
no code (only documentation, pictures or the Homebrew listing), private forks and copies uploaded as new
repositories. Commits left out for changing no code are still listed, folded, at the end of the next issue, if
one opens within 30 days of the commit; on their own they open none.
</details>

## 🌳 History

```
FriedChickenButt/youtube-webos       the original project (inactive since 2024)
  └─ webosbrew/youtube-webos           the community-maintained continuation
       └─ NicholasBly/youtube-webos      a rewrite with many features
            └─ foxi69/youtube-webos        YouTube Foxtended
```

YouTube Foxtended started as a fork of NicholasBly's rewrite and has grown into an app of its own. Good work on the
other forks of the project still finds its way in: the daily [fork watch](#new-work-on-other-forks) reports it, and
what is ported is credited in [CHANGELOG.md](CHANGELOG.md).

## ☕ Support

If this app makes your TV nicer to use, you can buy me a coffee on
[**Ko-fi**](https://ko-fi.com/foxi69). It is entirely optional: the app is and stays free.

<p align="center">
  <a href="https://ko-fi.com/foxi69"><img src="https://img.shields.io/badge/Support%20me%20on-Ko--fi-ff5e5b?style=for-the-badge&logo=ko-fi&logoColor=white" alt="Support me on Ko-fi"></a>
</p>

## 🙏 Credits

- [FriedChickenButt](https://github.com/FriedChickenButt/youtube-webos), the original project.
- [webosbrew](https://github.com/webosbrew/youtube-webos), the community continuation.
- [NicholasBly](https://github.com/NicholasBly/youtube-webos), the rewrite YouTube Foxtended is built on.
- The authors of the forks whose fixes and features are ported here, credited per change in
  [CHANGELOG.md](CHANGELOG.md).

<p align="center">
  <img src="screenshots/sleeping-fox.svg" alt="The fox curled up, asleep. The app is and stays free." width="100%">
</p>

<p align="center"><sub>Made with 🦊 for LG TVs · <a href="LICENSE">GPL-3.0</a></sub></p>
