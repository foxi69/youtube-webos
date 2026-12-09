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

<p align="center">
  <b>YouTube Foxtended</b>: <b>ad-free YouTube for LG webOS TVs</b> (2016 and newer), with SponsorBlock, Return YouTube Dislike, DeArrow, playback speed, a programmable remote and dozens of fixes.<br>
  Built on <a href="https://github.com/NicholasBly/youtube-webos">NicholasBly/youtube-webos</a>, plus the best of every other fork of the project.
</p>

<p align="center">
  <a href="#-installation"><b>Install</b></a> ·
  <a href="#-troubleshooting"><b>Troubleshooting</b></a> ·
  <a href="#-highlights"><b>Highlights</b></a> ·
  <a href="#-remote-control"><b>Remote</b></a> ·
  <a href="#%EF%B8%8F-settings"><b>Settings</b></a> ·
  <a href="#-what-this-fork-adds"><b>What's new</b></a> ·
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
| Voice search does not work (webOS 26) | Voice search does not work on webOS 26. This is a known issue; no fix is known yet. |

**Reporting a bug:** open a [bug report](https://github.com/foxi69/youtube-webos/issues/new?template=bug_report.yml).
It asks for the app version, the package (webOS 22+ or legacy), the webOS version (TV Settings → General → About
This TV) and the steps that make it happen. A photo or phone video of the screen helps the most. Before you send it,
check that the official YouTube app is uninstalled, and that it still happens after closing the app fully and
starting it again.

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
to YouTube. A USB or Bluetooth keyboard can type in the search page (see *Type in Search with a Keyboard*).

## ⚙️ Settings

Open the panel with 🟩 **Green**, or with the 🦊 button the Magic Remote pointer shows. It has seven tabs; pick a
theme with **UI Theme** on the Interface tab, or click the fox in the panel header. Defaults are in the right-hand
column. A setting marked *webOS 25* appears on webOS 25 and newer, and one marked *guest* only in guest mode.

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

All filters except Ad Blocking and AI Videos' Mark need Ad Blocking on. The two lists are edited with a text box: type with the TV's
keyboard (OK on the box) or a USB/Bluetooth one, then OK; select an entry to remove it.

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
| Prefer Original Audio over Dubbed | Off |
| Audio-Only Mode Streams Audio Only | Off |
| Show Remaining Time / End Time (Remaining, End Time, Both) | Off |
| Show Most Replayed Graph Above the Seek Bar | Off |
| Hide Endcards | Off |
| Open Comments at the End of a Video (with autoplay off) | Off |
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
its storage was emptied.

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
| Clock in UI (Off, Time, Date and Time) | Off |
| Keep the Clock On During Playback | Off |
| Show Watch Time With the Clock | Off |
| Clock Background (Glass: see-through dark grey, Faint: the old, almost clear box) | Glass |
| OLED-Care Mode (True Black UI) | Off |
| Disable Notifications | Off |
| Type in Search with a Keyboard | On |
| Search: Upload Date (Any Time, Last Hour, Today, This Week, This Month, This Year) | Any Time |
| Search: Duration (Any, Under 4 min, 4-20 min, Over 20 min) | Any |
| Search: Type (Any, Videos, Channels, Playlists, Movies) | Any |
| Search: Only (Any, 4K, HDR, Live, Subtitles) | Any |
| Settings Button for the Pointer | On |
| Disable Animations | Off |
| Keep App Open When Paused | Off |
| Block webOS Cast Service (*webOS 25*) | On |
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
| Thumbnail Size (100% to 60%: smaller tiles on Home, the other browse pages and Search, so more fit in a row) | 100% |
| Keep the Focused Row's Size (Home's focused row is not drawn bigger; applies to rows loaded after the change: restart the app for a Home page already shown) | Off |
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

The tab shows the version and has a **Check for Updates Now** button. **Reset All Settings** needs a second press
within a few seconds, and puts every setting back to its default, apart from Separate Settings for Each Account itself and SponsorBlock's
time saved. With that on, it
resets this account's settings and the ones the whole TV shares; the other accounts keep theirs. **Clear YouTube's Player Data** (also two presses) is for a TV that gets only low resolutions or buffers until the app is reinstalled: it clears what YouTube keeps about its player and the TV (bandwidth estimate, quality cap, video server, visitor id) and restarts the app; this app's settings and the signed-in accounts stay. YouTube's server cookies stay too, so it may not help as much as a reinstall. **Support** has the
Ko-fi and project pages as QR codes. The settings are kept twice on the TV: when YouTube empties its storage, the app takes
them back from the second copy at its next start.
</details>

## 🆕 What this fork adds

<p align="center">
  <img src="screenshots/fork-trail.svg" alt="Fox paw prints walking through the last three releases" width="100%">
</p>

Compared to upstream NicholasBly 0.8.5 (2026-11-13). Much of 0.8.5 came from mirijanristic's fork, as this fork's
0.8.6 did, so what both now have is left out here: Load Rows Ahead, Smooth (SD) thumbnails, DeArrow, the date in
the clock, Back closing the settings, and most fixes to SponsorBlock, Force Max Quality, Max Thumbnail Quality and
Ad Blocking. Taken from webosbrew, NicholasBly's open pull requests and the other forks of the project; credits are
in [CHANGELOG.md](CHANGELOG.md). 0.8.5 is still upstream's latest release (checked 2026-11-27). Its 0.8.6 test builds
carry four of this fork's fixes: Fix Black Tile Previews on webOS 22 and newer, no unseen previews on playlist pages,
a pinned codec no longer holding videos at 480p, and chapter skips landing on the chapter's start.

**New**
- *0.11.0:* SponsorBlock's Skip button for Manual Skip segments, Blue to take an auto skip back, community chapters,
  Ignore Segments Shorter Than, Never Skip on These Channels and the time saved; a Queue row under the player; Force
  Max Quality with an upper limit; Skip AI-Upscaled Qualities; Subtitle Delay and Subtitle Position; Remember Playback
  Speed and Toggle Speed; DeArrow's Untranslated Titles; search filters for duration, type and features.
- *0.11.1:* Show Chapters, a chapter list for a remote key; Playback Speed 1.25x / 1.5x / 1.75x / 2x and Like Video
  actions; Show Original Titles without DeArrow too.
- *0.10.0:* tile previews again on most newer TVs (webOS 22 to 25), with a countdown on the tile; Repeat Video and
  Open Long-Press Menu as shortcut actions; Open Playing Previews Without Reloading; Open Comments at the End of a
  Video; DeArrow's Title Formatting on webOS 3-6.

<details>
<summary><b>Earlier releases</b> (up to 0.9.2)</summary>

- Auto-Translate Subtitles to a language of your choice.
- Auto Login: always ask who is watching.
- Separate Settings for Each Account: each YouTube account on the TV keeps its own settings; guest mode starts
  from the default settings every time (the TV's own device settings, such as the codec, still apply). A
  guest's changes to the account settings are not saved; a change to a device setting is, as it is the TV's.
  On the account selector the settings panel does not open (the previous account's settings are loaded
  there): choose an account first.
- Bindable yellow button, Sleep Timer and Audio-Only Mode.
- Magic Remote scroll-wheel seeking.
- SponsorBlock picks up segments submitted while you watch: re-checked during playback.
- Block webOS Cast Service as a switch (upstream blocks it with none).
- *0.8.6:* Remove Upcoming / Members-Only Videos filters, Turn On Translated Subtitles Automatically, typing in
  search with a USB/Bluetooth keyboard, Jump to Live, Show Video Quality on Start, a pointer button for the
  settings, Disable Animations and UI Brightness.
- *0.8.7:* no "Are you still watching?" pause, no paid-promotion banner, a clock that can stay on during playback,
  remaining time and end time, Mute Video Previews and Don't Turn On Subtitles by Themselves.
- *0.8.8:* from MickLesk's fork, Prefer Original Audio over Dubbed, Feed Filters (watched videos, short
  videos, blocked channels, title keywords), "Block channel" / "Not interested" / "Don't recommend channel" in the
  long-press menu, Start Page and a Left/Right seek step; from Dazzyelv's fork, Fit Page Beside Open Menu.
  The app waits for the network at launch instead of stopping on YouTube's error page.
- *0.9.0:* Playback Speed Control, on by default (upstream 0.8.5 has it as an experiment, off by default, on
  webOS 23 and newer), Show Video Quality Next to the Title, Show Watch Time With the Clock, Remove AI Videos and
  Mark AI Videos, Hide Recommended Videos Under the Player, Search: Upload Date.
- *0.9.1:* the name YouTube Foxtended, the About tab with an update check and What's New, Show Most Replayed Graph
  Above the Seek Bar.
- *0.9.2:* Reset All Settings, and a video queue from the long-press menu: queued videos play one after another,
  and it lasts until the app closes. Playback Speed Control on webOS 4-6 and 22 (AAC audio only), Remove Mixes,
  Hide Videos Older Than, Hide Repeated Videos, Hide Left Menu Entries, Remove Black Text Boxes and Keep App Open
  When Paused.
</details>

<details>
<summary><b>Fixed</b></summary>

- Ad blocking holds up against YouTube's "property locker"; previously playback could stall a few seconds in.
- webOS 25: the webOS Cast service is no longer blocked when a cast starts the app.
- Colour-button seeks no longer fire twice.
- The OLED overlay no longer hides the notifications.
- *0.8.6:* Ad Blocking on expanded shelves, held keys, Force Max Quality switched off from the home screen, and
  "fancy font" channel names on webOS 22+.
- *0.8.8:* about 20 more, found in a full test on a webOS 25 TV:
  - Force Max Quality stuck at 720p, and a pinned codec dropping every 60 fps format;
  - webOS 25: scroll-wheel seeking, Toggle Comments in other languages, Hide Sign-in Buttons in guest mode,
    the button that blocks the playing video's channel, Enter in keyboard search, remaining time on live streams;
  - Shorts left in search results, the History page left unfiltered, DeArrow titles that never showed,
    the Highlight jump undone on a partly watched video;
  - opening the running app again no longer reloads it and jumps to Home.
- *0.9.0:* the first home screen after a fresh start is filtered too; long settings pages scroll with the remote;
  playback speed keeps only the last 60 s of audio in memory.
- *0.9.1:* tile previews show their picture on webOS 3-6; playback speed on Dolby and surround videos, and at 1.25×
  on 2160p60; Force Max Quality on a video resumed part-way on webOS 25; DeArrow on live streams and its logo on
  every tile that needs it; Up and Down in the settings panel and in What's New.
- *0.9.2:* the clock after standby; chapter skip on a bar without chapters; AI, Shorts and live filters beside the
  player; DeArrow frees its thumbnail copies when switched off; a notification no longer shows twice.
- *0.10.0:* previews no longer open the video by themselves or go into the watch history; playback speed on
  webOS 4-6, and 0.5× and 0.75× on every TV that has it; translated subtitles from the first line; New Liquid Glass UI on the
  player's left buttons; chapter skips land on the chapter's start.
- *0.11.0:* the settings and the subtitle style survive YouTube TV emptying its storage; Toggle Subtitles picks the
  right track; the Queue row shows on webOS 25; no preview plays unseen on playlist pages; VP9 or H.264 instead of AV1
  above 1× on webOS 6 and older; SponsorBlock's marks follow the chapters on the progress bar.
- *0.11.1:* no words heard twice around a speed change; a higher Force Max Quality limit applies to the video playing;
  the OLED Black Overlay stays black over SponsorBlock's segment list; What's New is no longer see-through over a
  playing preview; a bound key no longer also reaches YouTube.
</details>

<details>
<summary><b>All features</b></summary>

- Support for webOS 3, 4, 5, 6, 22, 23, 24, 25, 26 and newer (2016 and newer LG TVs). webOS 1 and 2 are not supported.
- Ad blocking with a schema-based filter engine: cleaner Home, Search and Shorts. It also hides QR-code and
  shop overlays and the "Includes paid promotion" banner during playback.
- Optional filters: Shorts, live, upcoming, members-only and AI videos, Mixes, "Most Relevant" shelf, Top Live Games,
  recommendations under the player, guest sign-in prompts, watched videos, videos shorter than a set length or
  older than a set age, a video repeated on the same page, blocked channels and title keywords. Search: Upload Date.
- [SponsorBlock](https://sponsor.ajay.app/): every skip category, including Hook, Filler and muted segments, plus
  Highlight; a colour for every segment and a desktop-style segment list; auto, manual and seek-bar-only modes per
  category, and Skip Segments Once; full-video label and time with skips removed; new segments picked up during
  playback.
- Return YouTube Dislike in the description panel (off by default).
- [DeArrow](https://dearrow.ajay.app/) community titles and thumbnails in place of clickbait (off by default).
- Force Max Quality, Force Video Codec and Max Thumbnail Quality.
- Playback speed from 0.25× to 2× with the pitch kept (webOS 4 and newer; on webOS 4-6 and 22 with AAC audio only).
- Auto-Translate Subtitles, and the original audio in place of dubbed tracks.
- Bypass Nag Screens: account picker, Premium and other upsell screens, and "Are you still watching?".
  Optionally, always ask who is watching.
- Programmable remote: 0-9 and all four colour buttons, Magic Remote wheel seeking, a Left/Right seek step,
  more entries in the long-press menu of a video.
- Video queue: "Add to queue" in the long-press menu, with Play Next in Queue and Clear Queue shortcuts.
- Start Page: open on Subscriptions, the Library or the History.
- Hide Left Menu Entries: take Music, Gaming, News or any other fixed entry out of YouTube's left menu.
- About tab: update check, What's New after an update and Reset All Settings.
- OLED care: black overlay on Red, OLED-Care Mode (true-black UI), Audio-Only Mode, Sleep Timer.
- Smart clock (time, or date and time) that hides in fullscreen and when the description panel is open, or
  stays on during playback.
- Remaining time and end time beside the video's duration, and YouTube's "most replayed" graph above the seek bar.
- UI fixes: full description panel navigation, multiline titles, video shelf opacity, the page fitted beside the
  open menu, Fox, Blue and Red panel themes, YouTube logo style, emoji fix for webOS 3-4.
</details>

## 🌳 Where this fork comes from

```
FriedChickenButt/youtube-webos       the original project (inactive since 2024)
  └─ webosbrew/youtube-webos           the community-maintained continuation
       └─ NicholasBly/youtube-webos      rewritten, many features      ← this fork's upstream
            └─ foxi69/youtube-webos        this fork: upstream + the changes above
```

NicholasBly's changes are merged in regularly, and everything this fork adds stays on top of them. Work further
up the chain and on every other fork is reported by the daily [fork watch](#new-work-on-other-forks).
NicholasBly rewrote the codebase, so that work has to be ported rather than merged.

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

## ☕ Support

If this app makes your TV nicer to use, you can buy me a coffee on
[**Ko-fi**](https://ko-fi.com/foxi69). It is entirely optional: the app is and stays free.

<p align="center">
  <a href="https://ko-fi.com/foxi69"><img src="https://img.shields.io/badge/Support%20me%20on-Ko--fi-ff5e5b?style=for-the-badge&logo=ko-fi&logoColor=white" alt="Support me on Ko-fi"></a>
</p>

## 🙏 Credits

- [FriedChickenButt](https://github.com/FriedChickenButt/youtube-webos), the original project.
- [webosbrew](https://github.com/webosbrew/youtube-webos), the community continuation.
- [NicholasBly](https://github.com/NicholasBly/youtube-webos), the rewrite this fork builds on.
- The authors of the forks whose fixes and features are ported here, credited per change in
  [CHANGELOG.md](CHANGELOG.md).

<p align="center">
  <img src="screenshots/sleeping-fox.svg" alt="The fox curled up, asleep. The app is and stays free." width="100%">
</p>

<p align="center"><sub>Made with 🦊 for LG TVs · <a href="LICENSE">GPL-3.0</a></sub></p>
