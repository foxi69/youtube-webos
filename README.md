> [!WARNING]
> **This is a development branch.** So far, its changes have only been tested in desktop Chromium, not on a TV. If you build the app from it, please be aware that it may contain bugs!
>
> It will be tested on a TV before it is merged into `main`.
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
  <a href="https://foxi69.github.io/youtube-webos/"><b>Website</b></a> ·
  <a href="#-installation"><b>Install</b></a> ·
  <a href="#-troubleshooting"><b>Troubleshooting</b></a> ·
  <a href="#-features"><b>Features</b></a> ·
  <a href="#-remote-control"><b>Remote</b></a> ·
  <a href="#%EF%B8%8F-settings"><b>Settings</b></a> ·
  <a href="#-building"><b>Build</b></a> ·
  <a href="#-contributing"><b>Contribute</b></a> ·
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
      Every kind of part, with its own colour on the seek bar. Skip it, be asked first or only see it, and new parts are picked up while you watch.
    </td>
    <td width="33%" valign="top">
      <h3>🎮 Your remote, your rules</h3>
      All four colour buttons and 0-9 can run any action: speed, sleep timer, sound only, jump to live, chapters, subtitles and more. Magic Remote wheel seeks.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>🌍 Your subtitle language</h3>
      Auto-translated subtitles in 47 languages, Hungarian included, where the TV app normally offers about 16. Original audio in place of dubbed tracks.
    </td>
    <td valign="top">
      <h3>🖤 OLED care</h3>
      A black overlay on 🟥 Red while the audio plays, a true-black look, a sound-only mode and adjustable menu brightness.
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
      "Add to queue" in the long-press menu of any video (with <i>More in the long-press menu</i> on), or a button of the remote: the queued videos play one after another, the player's own next button goes along them, and a Queue row under the player shows them. The queue is kept until you play or clear it, also when the app is closed; nothing of it starts by itself.
    </td>
    <td valign="top">
      <h3>🔔 Updates on the TV</h3>
      The app checks for new releases and shows what is new after an update. With the Homebrew Channel, updating is one button.
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/themes.jpg" alt="The settings in Fox, Blue and Red, and in true black with OLED care" width="100%">
  <br><sub>The settings in <b>Fox</b>, <b>Blue</b> and <b>Red</b>, and in true black with <b>OLED care</b>.</sub>
</p>

<p align="center">
  <img src="screenshots/seekbar.png" alt="The seek bar of a video with its chapters, and SponsorBlock parts marked in their own colours" width="100%">
  <br><sub>SponsorBlock parts on the seek bar, each kind in its own colour, between the video's chapters.</sub>
</p>

## 📦 Installation

> [!IMPORTANT]
> The official YouTube app can stay, but a cast from the phone then opens there. To cast to this app, uninstall it
> before you sign in here: uninstalling it can clear this app's sign-in and settings too.

**1. The package** is `io.github.foxi69.foxtended_<version>_all.ipk` on the [**Releases**](https://github.com/foxi69/youtube-webos/releases/latest) page: one for every TV from webOS 3 (2016) on.

webOS 1 and 2 (2014-2015 TVs) are not supported.

**2. Install it** in one of three ways:

> [!TIP]
> New to installing apps outside LG's store? You need the **Homebrew Channel**: on a rootable TV see
> [webosbrew's rooting guide](https://www.webosbrew.org/rooting/), on any other TV use LG's
> [Developer Mode app](https://www.webosbrew.org/devmode/) (no root needed; LG's developer session has to be extended now and then, see the guide).

- 🍺 **[webOS Homebrew Channel](https://github.com/webosbrew/webos-homebrew-channel)** (recommended): add the repo link. It then offers each new release: press **Update** on this app's entry.

  `https://raw.githubusercontent.com/foxi69/youtube-webos/main/repo.json`

  The older `repo-webos22.json` link gives the same package. Look for this icon in the Homebrew Channel:

  <img src="homebrew/icon.png" alt="The icon of YouTube Foxtended: an orange fox shaped like a TV" width="72">

- 💻 **[Device Manager app](https://github.com/webosbrew/dev-manager-desktop)**: install the downloaded `.ipk`.
- ⌨️ **[webOS TV CLI tools](https://webostv.developer.lge.com/develop/tools/cli-installation)**:
  `ares-install io.github.foxi69.foxtended...ipk` (see [Development TV setup](#development-tv-setup)).

**Updating:** with the repo link added, press **Update** on this app's entry in the Homebrew Channel. The app's own **Update** button needs a TV that lets the app reach the Homebrew Channel, which webOS 25 and newer do not. Version 0.12 or older is another app: uninstall it first, then install this one, as uninstalling it clears the sign-in and settings of both. From 0.9.1 on it offers 1.0.0 as an update too, but its **Update** button puts this app beside it, not over it. There is no **Update** back to it either: uninstall this app, then install the older one. On a pre-release of 1.0.0 or newer, the Homebrew Channel's **Update** would take you back to the older full release. Without the Homebrew Channel, install the new `.ipk` the same way as the first one.

## 🩺 Troubleshooting

| Problem | What to do |
|---|---|
| It asks who is watching at every start | Turn on **Skip the questions** and **Sign in by itself** under App. |
| "Update available" comes back every day after the update | The app from 0.12 or older is still installed, and it is the one you open. Uninstall it, then sign in to the new one, YouTube Foxtended, and set it up again. |
| The app's own **Update** button does nothing | webOS 25 and newer do not let the app reach the Homebrew Channel. Update from the Homebrew Channel instead. |
| Installing fails on webOS 26 with "permission denied" | Update the [Device Manager app](https://github.com/webosbrew/dev-manager-desktop) to 1.99.20 or newer, or install with the [webOS TV CLI tools](https://webostv.developer.lge.com/develop/tools/cli-installation). |
| The app is gone, or will not start (TV in Developer Mode) | LG's developer session ran out, and one that has run out cannot be extended. Sign in to the Developer Mode app again and switch it on, see [webosbrew's guide](https://www.webosbrew.org/devmode/), then install the app again if it is gone. |
| A filter has no effect, or is greyed out | All of them, except *Marked* for AI videos, need **Ads** set to *Hidden*. |
| A video stays at 1× | On webOS 4-6 and 22 only videos with AAC audio change speed. webOS 3 has no speed control. |
| Casting from a phone does not work | Turn off **Block LG's own casting** under App and try again (webOS 25 and newer have it). If the app starts freezing after that, turn it back on. |
| A cast plays without this app's features (webOS 26) | On webOS 26 the TV's built-in Chromecast plays the cast itself and closes this app. To cast into this app, link the phone with a TV code: in the app open YouTube's settings → **Link with TV code**, then on the phone YouTube → Settings → **Watch on TV** → **Enter TV code**, and cast to that TV. |
| Playback stops at 1:00 with a QR code (mostly webOS 6, LG C1) | A change on YouTube's servers; no fix is known yet. Follow [#104](https://github.com/foxi69/youtube-webos/issues/104). |
| Typing on a USB or Bluetooth keyboard does nothing (seen on webOS 25 and 26, possible on older ones) | webOS does not pass a keyboard's letters to an app that runs in the mode this one needs (`netcast`); digits and arrows do arrive. The official YouTube app was reported to do the same. Use the on-screen keyboard; see [#115](https://github.com/foxi69/youtube-webos/issues/115). |
| Voice search does not work (webOS 26) | Voice search does not work on webOS 26. This is a known issue; no fix is known yet. |

**Reporting a bug:** open a [bug report](https://github.com/foxi69/youtube-webos/issues/new?template=bug_report.yml).
It asks for the app version, the webOS version (TV Settings → General → About
This TV) and the steps that make it happen. A photo or phone video of the screen helps the most. Before you send it,
check that it still happens after closing the app fully and
starting it again.

## 🧰 Features

Everything below is in the app. Ad blocking and SponsorBlock are on from the start; most of the rest is switched on
in the [settings](#%EF%B8%8F-settings).

**Ads and feeds**
- Ad blocking with a schema-based filter engine: cleaner Home, Search and Shorts, and no QR-code, shop or
  "Includes paid promotion" overlays during playback.
- Shorts, live, upcoming, members-only and AI videos, Mixes, the "Most relevant" row, top live games, the rows under the player, watched videos,
  videos shorter than a set length or older than a set age, repeated videos, blocked channels and words in the title: hidden if you like.
- Search results by upload date, length, kind (videos, channels, playlists, movies) and 4K, HDR, live or subtitles.
- [DeArrow](https://dearrow.ajay.app/) titles and pictures written by viewers in place of clickbait, with a title style;
  original, untranslated titles; [Return YouTube Dislike](https://returnyoutubedislike.com/) in the description.
- The red bar of the video you just watched, on its tiles as soon as you go back.

**[SponsorBlock](https://sponsor.ajay.app/)**
- Every kind of part, the highlight and parts that only mute included, each in its own colour on the seek bar.
- Skip, Ask first (with a Skip button), Show in seek bar or Off for each; Blue takes a skip back.
- New parts picked up while you watch, viewers' chapters on videos without chapters, a shortest length to skip,
  channels never skipped on, and the time skipping has saved you.

**Playback**
- The best quality, or the best up to a limit, without YouTube's AI-upscaled ones; the video codec of your choice.
- Speed from 0.25× to 2× with the pitch kept, on webOS 4 and newer, older TVs included; the last speed remembered, and one-press speed keys.
- Zoom: Fit, or Fill to crop the black bars around a 4:3 video.
- A video queue from the long-press menu or a button of the remote, repeat, stop after this video, a chapter list, jump to live, a sleep timer and a sound-only mode.
- Time left and end time, the video's quality under its title, and YouTube's "most replayed" graph above the seek bar.
- The video beside the comments and menus, not behind them.

**Subtitles and audio**
- Auto-translated subtitles in 47 languages, and a choice of subtitles at the start of a video.
- Colour, outline, background, strength, position and delay of the subtitles.
- Automatic subtitles by whole sentences, in place of words that roll in one by one.
- The original sound in place of dubbed tracks.

**Remote control**
- Any of about 40 actions on the four colour buttons, 0-9 and, where the TV passes them on, P+, P-, Stop, Info, List and Guide. A colour button can have another one outside a video, and a second one for when it is held down.
- Magic Remote wheel seeking, a Left/Right seek step, and a 🦊 button for remotes without colour buttons.
- More entries in a video's long-press menu: Add to queue, Block channel, Hide row, Not interested, Don't recommend channel.
- Typing in search with a USB or Bluetooth keyboard, on TVs older than webOS 25 (newer ones do not pass its letters to the app).

**Look**
- The settings in Fox, Blue or Red; OLED care (true black everywhere) and a black screen on Red; menu brightness, and menus that go darker when no key is pressed.
- YouTube's Liquid Glass look, for the settings too, and Stats for nerds as a see-through, rounded panel.
- A clock with four faces in the corner you pick, with the date, the time the video ends and the time watched.
- Smaller thumbnails for more in a row, the chosen row kept at its size, long titles that scroll, a shorter left menu,
  a start page and the YouTube logo style.
- Previews: the black ones fixed on TVs that play them over a black tile, previews in playlists, with or
  without sound, and opened full screen without loading again.

**Accounts and the app**
- No "Are you still watching?" or other questions, sign-in by itself, and separate settings for each account on the TV.
- An update check with What's new after an update, a reset of all settings, and one of YouTube's player data for a TV stuck
  at low resolutions.
- Settings kept twice on the TV, so they survive YouTube emptying its storage.
- webOS 3 to 26 (2016 and newer LG TVs), one package for all of them.

<p align="center">
  <img src="screenshots/fork-trail.svg" alt="Fox paw prints walking through the last three releases" width="100%">
</p>

What changed in each release, with credits for every change ported from a fork: [CHANGELOG.md](CHANGELOG.md)
and the [Releases](https://github.com/foxi69/youtube-webos/releases) page.

## 🎮 Remote control

<p align="center">
  <img src="screenshots/remote.svg" alt="A remote control pressing the red, green, yellow and blue buttons, and the TV showing what each one does" width="100%">
</p>

| Button | Default | Notes |
|---|---|---|
| 🟩 Green | Open/close the settings | If no colour button or number key opens the settings with one press, in a video or outside one, Green is forced back to it. The button set to *Open settings* also closes them. |
| 🟥 Red | Black screen | Blacks out the screen while the sound plays. Any button, or a click of the Magic Remote, brings the picture back and does nothing else. Notifications stay visible and the clock is hidden. In the settings it sets the chosen row back to its default, unless *Red*, *Red, outside a video* or *Red, held* is set to *Open settings*. |
| 🟨 Yellow | *None* (YouTube's own search) | Can be set to any action, see below. While it is *None*, YouTube's search binding keeps working. On the search results it goes back to the search bar; pressed there, it is YouTube's voice search. |
| 🟦 Blue | Skip or go to highlight | Just after SponsorBlock has skipped something, it takes the skip back. |
| 5 | Next chapter | |
| 0-4, 6-9 | *None* | Can be set to any action. |
| P+, P-, Stop, Info, List, Guide | *None* | Can be set to any action. Not every remote has them, and not every TV passes them on to apps. With *None* they do what they do in YouTube: Stop leaves the video. |
| Back | In the settings: a step back, then closes them | Otherwise YouTube's normal Back. Holding it to close the settings does not also go back a page. From a page a button opened over a video, one press leads back to the video. |
| Left / Right | YouTube's own | With *Left and Right jump* set, they seek by that step while the player controls are hidden. Held down, they go faster and faster (with *Notifications* on, as the message is what shows the place). |
| Hold OK on a video | YouTube's menu | With *More in the long-press menu* on, it also offers "Add to queue", "Block channel", "Not interested" and "Don't recommend channel", and on Home "Hide row". |
| Magic Remote wheel | Scrolls | With *Wheel seeks* on, each notch on the focused progress bar seeks 10 s. |
| Magic Remote pointer | Shows a 🦊 button | Moving the pointer shows a fox button in the top-right corner that opens and closes the settings, for remotes without colour buttons. |

Every colour button and number key, and P+, P-, Stop, Info, List and Guide, can do any of these; pick it under **Remote** in the settings:

- **Playback:** Play or pause, **Next video** (as the player's own Next button; with videos in the queue both play the next one of those), Fast forward, Rewind (the notice adds up the presses and says where you arrive; held down, they go faster and faster, as Left and Right do; a jump forward stops 5 s before the end of the video, or before what SponsorBlock skips there, and from there the next press goes past the end), **Start the video over** (from its first second, also while it is paused or at its end; a live stream from as far back as it goes), Next chapter, Previous chapter (the notice names the chapter),
  **Show chapters** (a list of the video's chapters with their start times, the one playing marked: Up/Down
  or the wheel to move, OK or a click to jump to one, Back to close; on a video with none, the ones SponsorBlock's viewers made, with
  *Viewers' chapters* on), **Jump to live** (back to the live edge of a live stream), Speed up, Speed down, Speed back to 1x,
  **Speed 1x or last** (from 1× to the last other speed, 1.5× before any, and back),
  **Speed 1.25x / 1.5x / 1.75x / 2x** (straight to that speed; pressed again at it, back to 1×),
  **Repeat the video** (the video starts again at its end instead of going on to the next one; ends with
  that video; not on live streams or videos of 1.2 s or less), **Stop after this video** (at its
  end the video is paused on its last picture instead of going on to the next one, also with a queue; Play goes on from
  there; ends with that video; on the same videos as *Repeat the video*, and only one of the two is on)
- **SponsorBlock:** Skip or go to highlight (just after a skip, it takes the skip back), Back to the last skipped part,
  **Never skip on this channel** (the channel playing goes on the list, or off it)
- **YouTube's menus:** Subtitles, Comments, Description, Save or Watch later, **Like** (the
  thumbs-up under the player; pressed again, the like is taken back)
- **Screen:** Black screen, **Stats for nerds** (on and off), **Zoom** (Fit or Fill), **Sound only** (hides the picture and keeps the sound; ends
  when you leave the video, not with a page opened over it), **Sleep timer** (each press steps 15/30/60/90/120 min, the end of this
  video unless it repeats, then off; pauses the video when it runs out)
- **Pages, from anywhere:** Open Subscriptions, Open History, Open Watch later (over a video too: Back then leads to the video, where it was; without
  an account it is YouTube's page to sign in), **Continue the last video** (the one you left last before its end, from where you left it and with its playlist,
  also after the app was closed; while a video is open it is the one before. A live stream opens live, and Shorts do not count)
- **App:** Open settings, Reload the page, **Show hidden videos** (everything *Home feed* hides, until you press it again), **Add to the queue** (the focused video), **Show the queue** (a list of its
  videos, next first: Up/Down or the wheel to choose, OK or a click to play one, Back to close; *Clear queue* is its first row. Hold OK on a video
  to pick it up: Up/Down or the wheel then move it, OK puts it down, Back puts it back where it was), Next in queue, Clear the queue, **Long-press menu** (the
  menu a held OK opens on the focused video, for phone remotes that cannot hold a key)

A colour button can do one thing in a video and another on every other page: set *Red, outside a video* (and the others) for Home,
Search and the rest. A Short counts as a video. The list has the actions that work there, and *None*.

A colour button can have a second action for when it is held for 2 seconds (*Red, held* and the others). What one press does
then waits until you let the button go. Colour buttons without one act as they are pressed.

On the search page a number is typed into the search. With a search result chosen, a number that has an action working there
(*Add to the queue*, say) does it instead.

Holding a key that runs a seek keeps seeking; holding any other bound key runs it once and is not passed on
to YouTube. A USB or Bluetooth keyboard can type in the search page if the TV passes its
letters to the app; webOS 25 and 26 do not (see *Type with a keyboard*).

## ⚙️ Settings

Open and close them with 🟩 **Green** (or the button you set to *Open settings*), or open them with the 🦊 button the Magic Remote pointer shows. The topics are on the left, each setting says what it
does, and a drawing shows what you are about to choose.

- **Arrows and OK:** Right goes into a topic, OK changes a setting or opens its choices, Left or Back goes back. Looking at a choice changes
  nothing until you press OK.
- **Magic Remote:** what you point at is the chosen one, as with the arrows (a topic's page opens with a click). Click anything, the wheel rolls the list, and the X in the corner closes the settings.
- 🟥 **Red** sets the chosen row back to its default; a list of channels or words asks for a second press first. The value of a row you have
  changed is in bold. If *Red*, *Red, outside a video* or *Red, held* is set to *Open settings*, one press of it closes them instead: click **Default** at the bottom with the Magic Remote.
- A greyed-out row says what to turn on first, or that this TV cannot do it. So does a video codec this TV cannot play, in its list.

Feature availability and behavior may differ between legacy webOS (3–6) and modern webOS (22+). Some settings or features may be unavailable or have limited functionality depending on the platform. Actual compatibility may vary by device and should be confirmed by user feedback.

<p align="center">
  <img src="docs/assets/settings-overview.jpg" alt="The settings of YouTube Foxtended: topics on the left, the most used settings on the right" width="100%">
</p>

<details>
<summary><b>🚫 Home feed</b>: ads, and what the feeds show</summary>
<br>
<p align="center"><img src="docs/assets/settings-home-feed.jpg" alt="The Home feed topic of the settings" width="640"></p>

| Setting | What it does | Default |
| ------- | ------------ | ------- |
| **Ads** | Takes the ads out of Home, Search and Shorts, and stops them in videos. | Hidden |
| **Shorts** | Takes out the Shorts rows and every Short. One that opens all the same is closed. | Shown |
| **Live videos** | Takes out streams that are live now. | Shown |
| **Upcoming videos** | Takes out premieres and streams that have not started. | Shown |
| **Members-only videos** | Takes out videos you can only watch as a paying member of the channel. | Shown |
| **Films to buy** | Takes out films you have to buy or rent first. Free films stay, and all of them in YouTube's own store, in History, Library and playlists. | Shown |
| **Mixes** | Takes out the playlists YouTube makes itself. Albums and charts stay. | Shown |
| **Top live games** | Takes out the row of games people stream now. | Shown |
| **"Most relevant" row** | Takes out the row YouTube puts above your newest subscriptions. | Shown |
| **Videos under the player** | Takes out the rows of recommended videos under a playing video. | Shown |
| **Watched videos** | Takes out videos you have seen 90% of. They stay in History, Library and playlists. | Shown |
| **Repeated videos** | Shows a video only the first time it turns up on a page. | Shown |
| **On Subscriptions** | Pick what Subscriptions shows. A kind you leave alone follows the other pages. | Same as elsewhere |
| **AI videos** | Videos YouTube itself labels as AI. Marked puts a badge on them. Hidden needs Ads set to Hidden. *Shown, Marked, Hidden* | Shown |
| **Shorter than** | Takes out videos shorter than this. *1, 2, 3, 5, 10 or 20 minutes* | Off |
| **Longer than** | Takes out videos longer than this. A stream that is live now has no length: it stays. *30 minutes, 1, 1.5, 2, 3 or 4 hours* | Off |
| **Older than** | Takes out videos uploaded longer ago than this. *1 week, 1, 3 or 6 months, 1 or 2 years* | Off |
| **Blocked channels** | Videos of these channels are taken out everywhere but on the channel's own page and in playlists. | None |
| **Words in the title** | Takes out videos with one of these words in the title. | None |
| **Words in names too** | The same words also take out videos of a channel with one of them in its name, and rows of Home with one in their name. | Off |
| **Rows on Home** | Rows with one of these names are taken out of Home and its topics, such as Gaming. | None |

Everything but *Marked* for AI videos needs **Ads** set to *Hidden*. **AI videos** set to *Hidden* takes a video out from the second time it is
listed, and not on playlist pages. **Watched videos** stay in History, Library and playlists.

The button action **Show hidden videos** (*Remote*) switches all of this off for a while, and the filters of *Search* too: the page is loaded
again with everything in it. Ads stay out. Pressed again, all is hidden as before. It also ends when you change one of these settings or start
the app again. Over a video, the rows under the
player follow with the next video you open. The left menu stays as it is.

**On Subscriptions** has a switch for Shorts, live, upcoming and members-only videos, Mixes, watched and repeated videos. It counts on that
page alone and stays when the kind's own row changes: Shorts can go from Home and every other page and stay on Subscriptions, or the other way
round. A Short you open from Subscriptions is closed only when Shorts are hidden there.

**Blocked channels**, **Words in the title** and **Rows on Home** have a text box: OK on it opens a keyboard, and its *Done* adds what you
typed. OK on a name in the list takes it out. It stays in its line until you leave the list, and OK puts it back. The keyboard has a-z, the
digits, four signs and the letters of the language YouTube or the TV is set to. Some languages have only a-z and the digits: Thai, Chinese,
Japanese, Korean, Persian, Urdu and the languages of India among them. Where the TV's own keyboard opens, that one is used. Channels can also be
blocked without typing: with *Block this video's channel* in the list while one plays, or with "Block channel" in the long-press menu (*More in
the long-press menu*).

**Rows on Home** needs the whole name of the row, as YouTube shows it. "Hide row" in the long-press menu of the first videos of a row adds it for you.
A row without a name cannot be hidden, and a row YouTube gives another name comes back. For a row whose name changes, add the part that stays
the same to **Words in the title** and turn on **Words in names too**.

**Older than** reads the "2 years ago" on the tile. On webOS 6 and newer it works in any language YouTube is set to; on webOS 3-5 in English,
Hungarian, German, Spanish, French, Italian, Portuguese, Dutch, Polish, Russian, Ukrainian, Turkish, Chinese, Japanese and Korean. A video as
old as the setting goes too ("1 year ago" at a year), and one without a readable date stays. It and **Repeated videos** leave the history, the
library, playlists and search alone.
</details>

<details>
<summary><b>🧭 Browsing</b>: start page, thumbnails, previews, search</summary>
<br>
<p align="center"><img src="docs/assets/settings-browsing.jpg" alt="The Browsing topic of the settings" width="640"></p>

| Setting | What it does | Default |
| ------- | ------------ | ------- |
| **Start page** | The page the app opens on. Applies from the next start. *Home, Subscriptions, Library, History*, and what else YouTube's left menu has: *Music, Live, Gaming* and so on | Home |
| **Left menu** | Pick what the left menu shows. Home always stays. Applies from the next start. | All shown |
| **More in the long-press menu** | Adds Add to queue, Not interested, Don't recommend channel, Block channel and, on Home, Hide row. | Off |
| **Fit the page beside the menu** | Shrinks the page when the left menu is open, instead of pushing it off the screen. webOS 5 and newer | Off |
| **Sharper thumbnails** | Original is the safest, Fast is the sharpest, Smooth is the lightest for the TV. *Off, Original, Fast, Smooth* | Off |
| **Thumbnail size** | Smaller ones, so more fit in a row. *100% to 60%* webOS 6 and newer | 100% |
| **Text under them** | Full size keeps the titles as big as at 100%. Needs a smaller Thumbnail size. *With the thumbnail, Full size* webOS 6 and newer | With the thumbnail |
| **Keep the chosen row's size** | YouTube draws the chosen row bigger on Home. This keeps it like the others. | Off |
| **Scroll long titles** | A title that is cut off scrolls after 2 seconds on it. | Off |
| **Numbers in playlists** | Each video of a playlist shows its place in the list. A part of the page from which removed or private videos are missing has no numbers. | Off |
| **Original titles** | Shows titles as the uploader wrote them, not translated into your language. | Off |
| **Video previews** | What plays when you stop on a video in the feed. *As in YouTube, Off, Without sound, With sound* | As in YouTube |
| **Carry the preview on** | OK on a playing preview goes on with it full screen, without loading again. | Off |
| **Preview opens the video** | A preview left playing opens its video after this time. *Off, 5 s, 10 s, 20 s, 30 s, 40 s* | Off |
| **Previews in playlists** | Also in Watch later. Some webOS 25 TVs play only their sound. | Off |
| **Fix black previews** | For a preview that has sound but shows a black tile. | On |
| **Uploaded** | Search shows only videos this new. *Any time, Last hour, Today, This week, This month, This year* | Any time |
| **Length** | Search shows only videos this long. *Any, Under 4 min, 4 to 20 min, Over 20 min* | Any |
| **Kind** | Search shows only this kind. *Any, Videos, Channels, Playlists, Movies* | Any |
| **Only with** | Search shows only videos that have this. *Any, 4K, HDR, Live, Subtitles* | Any |
| **Type with a keyboard** | The letters of a USB or Bluetooth keyboard go into Search. webOS 3 to 24 | On |

**Start page** is not used on a launch into a video. When YouTube's menu no longer has the page you picked, the app opens on Home. **Left menu** lists the menu's fixed entries, not the subscribed channels or Home, once
YouTube has loaded the menu.

**Original titles** asks YouTube's own oEmbed (youtube.com) once per video shown, nothing else. With DeArrow on, its title still comes first,
and the original is written as *Title style* says.

**Video previews:** *Off* and the two sound choices set YouTube's own setting. A preview that opens its video by itself is loaded again at the
full quality when *Best quality* is on, unless *Carry the preview on* is on too. The time of *Preview opens the video* counts from when the
preview plays. The preview ends when the settings open over it, and a video you come back from does not open again by itself. With it off, a
channel page's header buttons play no preview: YouTube opens its video 8 s into one, whatever time is chosen here.

**Text under them** at *Full size* leaves more room between the rows, so fewer of them fit on the screen.
</details>

<details>
<summary><b>🖥️ Picture and sound</b>: quality, codec, zoom, original sound</summary>
<br>
<p align="center"><img src="docs/assets/settings-picture-and-sound.jpg" alt="The Picture and sound topic of the settings" width="640"></p>

| Setting | What it does | Default |
| ------- | ------------ | ------- |
| **Best quality** | Plays the best quality there is, up to this size. One you pick in the player still wins. *Off, Max, Up to 2160p, Up to 1440p, Up to 1080p, Up to 720p, Up to 480p* | Off |
| **Skip AI-upscaled** | Leaves out YouTube's Super resolution levels, made from a smaller video. | On |
| **Show the quality** | Tells you which quality is playing. *Off, At start, Under the title, Both* | Off |
| **Video codec** | Only change this if videos stutter on your TV. Applies from the next video. *Auto, AV1, VP9, AVC, HEVC, Avoid AV1* | Auto |
| **Zoom** | Fill crops the picture to the whole screen, for old 4:3 videos. *Fit, Fill* | Fit |
| **Original language** | Plays the original sound when the video is also dubbed. Applies from the next video. | Off |
| **Sound only saves data** | In sound-only mode the picture is not downloaded either. Works at normal speed. | Off |

**Best quality** plays the best quality the video has. With *Up to*, it plays the best up to that size:
- The bigger qualities are left out, so YouTube's own adaptive stream stays under the limit too. Each counts by the number YouTube gives it: an
  upright video's 608x1080 is 480p.
- A change applies at once, to the playing video too. Raised above the limit the video loaded under, the video is loaded again where it is; a
  paused one when it plays on.
- It is no hard limit: a video with nothing that small (Up to 480p on a video of 720p and 1080p) keeps all its qualities, rather than play no
  picture.

**Skip AI-upscaled** leaves out YouTube's "Super resolution" qualities, upscaled from a smaller video by AI. With an *Up to* limit too, the limit
wins: when only upscaled qualities fit under it, those stay.

**Sound only saves data** counts for songs from an album too: YouTube shows only their cover, and the picture behind it is not downloaded. A song
that somebody uploaded with a picture of their own keeps it.

**Zoom** does not touch Shorts. Bars inside a 16:9 video stay, bars inside a 4:3 one may be cropped. Tested on webOS 26; an older TV may keep the
bars.
</details>

<details>
<summary><b>💬 Subtitles</b>: language, position, look</summary>
<br>
<p align="center"><img src="docs/assets/settings-subtitles.jpg" alt="The Subtitles topic of the settings" width="640"></p>

| Setting | What it does | Default |
| ------- | ------------ | ------- |
| **When a video starts** | Translated turns on only subtitles in the language below. Applies from the next video. *As in YouTube, Off, Translated* | As in YouTube |
| **Translate to** | Adds subtitles in this language when the video has none. YouTube translates them. Applies from the next video. *47 languages, see below* | Off |
| **None if it is spoken** | With Translated: a video already in that language starts without subtitles. Applies from the next video. | Off |
| **Delay** | For subtitles out of step with the sound. Applies from the next subtitles. *0.25 to 2 s earlier or later* | Off |
| **Whole sentences** | Automatic subtitles come a sentence at a time, not word by word. Applies from the next subtitles. | Off |
| **Position** | Lifts the subtitles, for a soundbar that covers the bottom of the picture. *Normal, Higher, Highest* | Normal |
| **Colour** | The colour of the letters. *As in YouTube, White, Light grey, Grey, Dark grey, Yellow, Orange, Red, Light red* | As in YouTube |
| **Outline** | The dark edge around the letters. *As in YouTube, Soft, Sharp, Bold* | As in YouTube |
| **Background** | The box behind the letters. *As in YouTube, None, Black 50%, Black 75%, Black 100%* | As in YouTube |
| **Strength** | Lower is fainter. Kind to an OLED screen. *100% to 5%* | 100% |

**Translate to** offers Hungarian, English, German, Spanish, French, Italian, Portuguese, Catalan, Dutch, Polish, Czech, Slovak, Romanian,
Croatian, Serbian, Slovenian, Bulgarian, Greek, Turkish, Ukrainian, Russian, Swedish, Danish, Finnish, Norwegian, Estonian, Latvian, Lithuanian,
Arabic, Hebrew, Persian, Urdu, Hindi, Bengali, Tamil, Telugu, Indonesian, Malay, Filipino, Vietnamese, Thai, Japanese, Korean, Chinese (Simplified
and Traditional), Swahili and Afrikaans. The chosen language is pinned to the top of the subtitle menu; if the video has no subtitle in it, a
"*Language* (auto-translated)" track is added, translated by YouTube's own servers. It is made from the subtitles in the language spoken, else
from the English ones, else from another uploaded one, else from YouTube's speech recognition.

YouTube refuses to translate at times, for hours. The subtitles the translation is made from then show in its place, with a message. With
*Translated*, videos start with those for an hour after that. A translated track picked by hand is always asked for, and the first one that comes
ends the hour.

With *Whole sentences*, a sentence shows whole from its first word until the next one begins, or for 2 seconds after its end. One of more than
100 letters comes in parts, cut at a comma or a pause. YouTube goes on drawing the subtitles, in your style. Uploaded subtitles and those of
live streams stay as they are.

The subtitle style picked in YouTube's own settings is kept: YouTube gives it an expiry date, and lost it whenever its storage was emptied. A
choice under *How they look* other than *As in YouTube* overrides that style; set it back to use YouTube's own again.
</details>

<details>
<summary><b>▶️ Player</b>: speed, seeking, what is on the screen</summary>
<br>
<p align="center"><img src="docs/assets/settings-player.jpg" alt="The Player topic of the settings" width="640"></p>

| Setting | What it does | Default |
| ------- | ------------ | ------- |
| **Speed menu** | Adds speeds from 0.25x to 2x to the player. Needs webOS 4 or newer. | On |
| **Remember the speed** | Starts the app at the speed you last picked, not at 1x. | Off |
| **Quick speed change** | A new speed starts without loading the video again. Needs webOS 5 or newer. Applies from the next video. | Off |
| **Left and Right jump** | How far one press jumps while the controls are hidden. *As in YouTube, 5 s, 10 s, 15 s, 30 s, 60 s* | As in YouTube |
| **Wheel seeks** | The Magic Remote's wheel moves the video when the seek bar is chosen. | Off |
| **Time left** | Shows how much is left, or when the video will end. *Off, Time left, Ends at, Both* | Off |
| **Most replayed graph** | Draws the parts people watch again above the seek bar. | Off |
| **Dislike count** | Brings the number back. The id of every video you open goes to Return YouTube Dislike. | Off |
| **End cards** | The video tiles that cover the picture in the last seconds. | Shown |
| **Ask, Thanks, Shopping** | Three buttons in the player's row. Applies from the next video. | Shown |
| **Live chat** | The viewers' messages over a live stream. Hidden, the TV does not load them either. Applies from the next video. | Shown |
| **Chat side** | *Right, Left*. On the side of the title, the left in most languages, the chat is not there while the player's bar is up. | Right |
| **Chat size** | The letters and the pictures get smaller together. Close a chat that is open and open it again after a change. *100%, 80%, 65%* | 100% |
| **Chat background** | *Solid, Faint*: with Faint the video shows through behind the messages. Paid messages keep their colours. | Solid |
| **Shrink beside menus** | The video gets smaller and plays on next to the comments and menus, not behind them. | Off |
| **Search over the video** | Yellow opens YouTube's search and the video plays on, darkened, behind it and its results. Yellow again returns to the video. Previews of the results stay off meanwhile, and SponsorBlock goes on skipping. | Off |
| **Comments at the end** | Opens the comments when the video is over. With autoplay on, the next video starts 5 seconds after you close them, unless you press a key in between. In a playlist and with videos in the queue the next one comes at once, without them. | Off |
| **Next Short by itself** | At the end of a Short the next one starts. After an hour without a key the Short repeats. Needs Shorts shown. | Off |
| **Remove black text boxes** | Takes away the boxes YouTube puts behind titles and times to save memory. | On |

**Speed menu** unlocks YouTube's Speed menu: 0.25× to 2× with the pitch kept.
- Every launch starts at 1×. With **Remember the speed** on, it starts at the speed last set; a live stream still plays at 1×.
- With **Quick speed change** on, the video is still loaded again where YouTube switches its quality with the speed: a 4K video plays at 1080p
  above 1×. So is one that is loaded as sound alone (**Sound only saves data**), as that plays at 1× only.
- Off 1×, a video with surround audio plays in stereo.
- webOS 4-6 and 22 have no WebCodecs, so the audio is decoded the older way, which works with **AAC audio only**: off 1× the video plays its AAC
  track, and a video without one stays at 1×.
- Not on webOS 3.

**Dislike count** sends the id of every video you open to returnyoutubedislikeapi.com.
</details>

<details>
<summary><b>⏭️ SponsorBlock</b>: what to skip, and how</summary>
<br>
<p align="center"><img src="docs/assets/settings-sponsorblock.jpg" alt="The SponsorBlock topic of the settings" width="640"></p>

| Setting | What it does | Default |
| ------- | ------------ | ------- |
| **SponsorBlock** | Skips the parts other viewers have marked, such as paid promotion. | On |
| **Sponsor** | Paid promotion inside the video. *Skip, Ask first, Show in seek bar, Off* | Skip |
| **Intro** | An opening or a pause with nothing in it. *Skip, Ask first, Show in seek bar, Off* | Skip |
| **Credits** | End cards and credits. *Skip, Ask first, Show in seek bar, Off* | Skip |
| **"Like and subscribe"** | Reminders to like, subscribe or follow. *Skip, Ask first, Show in seek bar, Off* | Skip |
| **Self-promotion** | Unpaid promotion: merchandise, donations, the channel's other videos. *Skip, Ask first, Show in seek bar, Off* | Skip |
| **Talk in a music video** | Parts of a music video that are not music. *Skip, Ask first, Show in seek bar, Off* | Skip |
| **Filler** | Jokes and detours that the video does not need. *Skip, Ask first, Show in seek bar, Off* | Show in seek bar |
| **Hook or greeting** | The teaser at the start, and hellos and goodbyes. *Skip, Ask first, Show in seek bar, Off* | Show in seek bar |
| **Preview or recap** | What is coming up, or what happened last time. *Skip, Ask first, Show in seek bar, Off* | Show in seek bar |
| **Highlight** | The one moment most people came for. *Go straight to it, Ask when it loads, Show in seek bar, Off* | Show in seek bar |
| **Parts in this video** | The parts marked in the video that is open: name, time and colour. | n/a (not a setting) |
| **Leave parts under** | Parts shorter than this are played, not skipped. *1, 2, 3, 5 or 10 s* | Off |
| **Skip only once** | If you go back to a skipped part, it plays. | Off |
| **Parts that only mute** | Some parts turn the sound off and let the picture play. | Off |
| **Look for new parts** | Asks again while the video plays, for parts marked just now. | On |
| **Mark all-ad videos** | Shows an icon when the whole video is an advertisement. | Off |
| **Length without skips** | Shows how long the video is with the skipped parts left out. | Off |
| **Viewers' chapters** | Next and Previous chapter use these when the video has none of its own. | On |
| **Never skip on** | Nothing is skipped on the videos of these channels. | None |
| **Count my skips** | Tells SponsorBlock which parts were skipped, for the people who marked them. | Off |
| **Time saved** | What skipping has saved you. OK starts the count again. | n/a (not a setting) |

Each kind of part has its own colour on the seek bar: it is under the choices of its row. The message after a skip has an edge in that colour. 🟦 Blue within 8 s of a skip takes it back.

**Count my skips** tells sponsor.ajay.app which parts were skipped (their ids only), as SponsorBlock's own extension does.
</details>

<details>
<summary><b>🏹 DeArrow</b>: better titles and pictures</summary>
<br>
<p align="center"><img src="docs/assets/settings-dearrow.jpg" alt="The DeArrow topic of the settings" width="640"></p>

| Setting | What it does | Default |
| ------- | ------------ | ------- |
| **DeArrow** | Swaps clickbait titles and pictures for ones written by viewers. | Off |
| **Mark what it changed** | Puts the DeArrow logo on the tiles of those videos. | On |
| **Better titles** | Uses the title viewers voted for. | On |
| **Keep the fine ones** | A title that voters found funny, clever or clear stays as it is. | Off |
| **Title style** | Evens out capitals. webOS 3 to 5 have Title Case alone. *As written, Title Case, Sentence case, lower case, First letter, Every Word* | Title Case on an English TV, else As written |
| **Remove emojis** | Takes emojis and fancy letters out of titles. | On |
| **Better pictures** | Uses the frame viewers voted for. | On |
| **If there is none** | For a random frame, the id of every video shown goes to DeArrow's server. *Random frame, Start frame, Middle frame, End frame, YouTube's own, Blank* | Random frame |

DeArrow asks sponsor.ajay.app by hash prefix, like SponsorBlock; a picture it shows (and the random frame's time) is asked for by the video's id.
Its answers for the latest 1000 videos stay on the TV, so their titles are there at the next start; each is asked for again after 3 days, or after
12 hours when nobody had sent anything in for the video. Switching DeArrow off deletes them.

The title over the player changes too, without the logo. The video's Description keeps YouTube's.
</details>

<details>
<summary><b>🎮 Remote</b>: what each key does</summary>
<br>
<p align="center"><img src="docs/assets/settings-remote.jpg" alt="The Remote topic of the settings" width="640"></p>

| Setting | What it does | Default |
| ------- | ------------ | ------- |
| **Red** | Any action | Black screen |
| **Green** | Any action. One press of a colour or number key has to open the settings | Open settings |
| **Yellow** | Any action. With *None*, YouTube's own search key works | None |
| **Blue** | Any action | Skip or go to highlight |
| **Red, outside a video**, **Green, outside a video**, **Yellow, outside a video**, **Blue, outside a video** | What one press of the button does on every page but a video or a Short | Same as in a video |
| **Red, held**, **Green, held**, **Yellow, held**, **Blue, held** | A second action for the button, when it is held for 2 seconds | None |
| **5** | Any action | Next chapter |
| **0-4, 6-9** | Any action | None |
| **P+**, **P-**, **Stop**, **Info**, **List**, **Guide** | Any action. Not every remote has these buttons, and not every TV passes them on to apps. With *None*, YouTube's own Stop works: it leaves the video | None |

The actions are listed under [Remote control](#-remote-control).
</details>

<details>
<summary><b>🎨 Appearance</b>: colours, OLED care, clock</summary>
<br>
<p align="center"><img src="docs/assets/settings-appearance.jpg" alt="The Appearance topic of the settings" width="640"></p>

| Setting | What it does | Default |
| ------- | ------------ | ------- |
| **Colours** | The colours of this settings screen. *Fox, Blue, Red* | Fox |
| **Liquid Glass** | YouTube's buttons and this screen look like glass. With OLED care this screen stays black. | Off |
| **OLED care** | True black everywhere, to spare an OLED screen. The frame round a Short goes out 4 seconds after the last key. | Off |
| **Black under the player's rows** | How strong the black behind the rows under a video is. Needs OLED care. *100% to 0%* | 100% |
| **Menu brightness** | Dims YouTube's menus and pictures, never the playing video. *100% to 40%* | 100% |
| **Menus go darker** | When no key is pressed for this long, to spare an OLED screen. Any key, click or move of the pointer brings the light back. Never while a video or a preview plays, or while the page shows a code for your phone. *Off, After 15 s, After 30 s, After 45 s* | Off |
| **Animations** | Off makes the menus feel quicker on an old TV. | On |
| **YouTube logo** | The logo at the top of every page. *As in YouTube, Premium, Hidden* | As in YouTube |
| **Clock** | Shows the time in the corner. *Off, Time, Date and time, Short day, date, time, Full day, date, time* | Off |
| **Clock face** | How the clock looks. All but *Digits* show the time only, without the date. Needs the clock. *Digits, Dial, Flip cards, Seven segments* | Digits |
| **Clock corner** | *Top right* goes left by itself on a playlist's page; the other corners hold everywhere. At the bottom the clock is not there while the player's bar is up, and it stands at the top while a live chat is on its side. Needs the clock. *Top right, Top left, Bottom right, Bottom left* | Top right |
| **12 or 24 hours** | For the clock, and for the time a video ends. The TV's language decides, unless you pick. Needs the clock, or *Ends at* under *Player*. *As the TV, 12 hours, 24 hours* | As the TV |
| **Also during a video** | Keeps the clock on the screen while a video plays. Needs the clock. | Off |
| **Not in the menus** | Hides the clock on Home, Search and the other pages. It shows only with a video. Needs the clock, and *Also during a video* with the clock at the bottom. | Off |
| **Only after a key press** | The clock goes out 10 seconds after the last key, to spare an OLED screen, and comes back with the next one. Needs the clock. | Off |
| **When the video ends** | Beside the clock, while a video is open: *ends 21:10*. It follows a pause, a jump and the speed. Not on live streams. Needs the clock, and *Also during a video* with the clock at the bottom. | Off |
| **Time watched** | Beside the clock: how long videos have played since the app started. Needs the clock. | Off |
| **Clock background** | The box behind the digits. The other clock faces have their own. *Glass, Faint* | Glass |
</details>

<details>
<summary><b>🦊 App</b>: accounts, updates, reset</summary>
<br>
<p align="center"><img src="docs/assets/settings-app.jpg" alt="The App topic of the settings" width="640"></p>

| Setting | What it does | Default |
| ------- | ------------ | ------- |
| **Skip the questions** | Goes past the screens YouTube stops you with at the start. Applies from the next start. | On |
| **Sign in by itself** | Goes straight to your account, without asking who is watching. Applies from the next start. | On |
| **Settings per account** | Each account keeps its own choices and queue. | Off |
| **Less tracking** | Stops part of what YouTube reports about how you use the app. | Off |
| **Notifications** | The short messages this app shows in the corner. | On |
| **Fox button** | A button in the corner that the Magic Remote's pointer can click to open this screen. | On |
| **Stay open when paused** | YouTube closes itself 20 minutes after you pause. This stops that. | Off |
| **Block LG's own casting** | LG's casting service gets in the way of casting to the app. webOS 25 and newer | On |
| **App version** | The version you have. OK looks for a newer one, and installs it where the TV lets the app do that. | n/a (not a setting) |
| **Look by itself** | Once a day, when you open the app. | On |
| **Show what is new** | A list of the changes, once after an update. | On |
| **Restart the app** | As if you closed the app and opened it again. A running sleep timer is then off. | n/a (not a setting) |
| **All settings** | Sets every setting back to its default. Settings per account and the time saved stay as they are. | n/a (not a setting) |
| **YouTube's player data** | For a TV that gets only low quality or keeps loading. Your settings and accounts stay, and the app restarts. | n/a (not a setting) |
| **Support on Ko-fi** | The app is free and stays free. If you would like to support it, scan the code with your phone. | n/a (not a setting) |
| **Project on GitHub** | The list of changes, and the place to report a problem. | n/a (not a setting) |

**Sign in by itself** needs *Skip the questions*; off, the app always asks who is watching.

**Settings per account:** each YouTube account on the TV keeps its own settings and its own video queue, and the settings that belong to the TV (the codec, say) stay shared.
Guest mode starts from the defaults and an empty queue every time, and what a guest changes or queues is not kept. On the account selector the settings do not open:
choose an account first.

**Restart the app** is for the settings that apply from the next start. It needs a second OK within a few seconds. The app opens on your start page, not on
the video that was open. Your account, the video queue and the videos *Continue the last video* knows stay. With *Settings per account* on, a guest starts from the defaults and an empty queue again.

**All settings** (a second OK too) puts every setting back to its default, apart from *Settings per account* itself and
SponsorBlock's time saved, and forgets the videos *Continue the last video* knows. The video queue stays. With *Settings per account* on, it resets this account's settings and the ones the whole TV shares; the other
accounts keep theirs.

**YouTube's player data** (a second OK too) is for a TV that gets only low resolutions or buffers until the app is reinstalled. It clears what
YouTube keeps about its player and the TV (bandwidth estimate, quality cap, video server, visitor id) and restarts the app; this app's settings
and the signed-in accounts stay. YouTube's server cookies stay too, so it may not help as much as a reinstall.

The settings are kept twice on the TV: when YouTube empties its storage, the app takes them back from the second copy at its next start.
</details>

## 🚀 Autostart

To start the app automatically, run this via SSH or Telnet:

```sh
luna-send-pub -n 1 'luna://com.webos.service.eim/addDevice' '{"appId":"io.github.foxi69.foxtended","pigImage":"","mvpdIcon":""}'
```

"YouTube Foxtended" then appears as an input next to HDMI and Live TV. If it was the last selected input, it starts when the
TV is turned on. It also starts much faster, because it keeps running in the background; the cost is somewhat
higher idle memory use, which is barely noticeable in practice. If the TV is not online yet when the app starts,
the app waits and opens YouTube by itself once the network is up.

To turn autostart off:

```sh
luna-send-pub -n 1 'luna://com.webos.service.eim/deleteDevice' '{"appId":"io.github.foxi69.foxtended"}'
```

## 🔨 Building

```sh
git clone https://github.com/foxi69/youtube-webos.git
cd youtube-webos
npm install                                  # again only when package.json changes

npm run build && npm run package
```

This creates `dist/io.github.foxi69.foxtended_<version>_all.ipk`. On Windows, `build-local.cmd` does all of it.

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

1. Every push to `main` runs [Draft release](.github/workflows/release.yml). It builds the `.ipk` and puts
   it in a **draft** release `v<version>`, with [`.github/release-notes.md`](.github/release-notes.md) and the
   CHANGELOG as release notes. Drafts are visible only to the repository's owner and collaborators.
2. Give the notes their number on `main`, by a pull request: `## [Unreleased]` in CHANGELOG.md becomes
   `## [<version>] - <yyyy/mm/dd>`. The website and the app's update window show numbered versions only.
3. Download the `.ipk` from the draft on the [Releases](https://github.com/foxi69/youtube-webos/releases) page and
   install it on the TV.
4. If it works, open the draft and press **Publish release**. A full release creates the tag and runs
   [Update Homebrew Repository](.github/workflows/build_repo.yml), which points `repo.json`, `repo-webos22.json`
   (the same, for whoever added that link) and `homebrew/manifest.json` (for webosbrew's repository) at the new release, so Homebrew Channel offers the update. It also writes the
   release's version into `package.json`, `package-lock.json` and `assets/appinfo.json` on `main`, so a local build
   shows it, and moves the version flags of `screenshots/fork-trail.svg` on to the last three releases
   ([`tools/release-bump.cjs`](tools/release-bump.cjs)). None of them moves back for a release older than what
   `main` has. Without a CHANGELOG section for the version it stops before it writes any of this: add the section on `main` and
   press **Re-run all jobs** on that same run (one started by hand leaves the version files as they were). Tick **Set as a pre-release** first to let testers download it while the Homebrew repository and
   `main` stay on the latest full release.

**Version rule:** the draft takes the version in `package.json` while that is not published yet, so raising it by
hand wins. Otherwise later pushes refresh the highest published release if it is a pre-release, or else the open
draft; with neither, a new draft starts one patch above the highest published release (0.8.8 -> 0.8.9). A draft's
build writes its version into `package.json` and `appinfo.json` on the runner only; `main` takes it when the release
is published as a full release (step 4). Drafts of other versions are deleted.

### New work in related forks

The [Fork watch](.github/workflows/fork-watch.yml) workflow runs every day. It checks the fork tree of
FriedChickenButt, webosbrew and NicholasBly (forks of forks included, as deep as they go), and the pull requests and
new issues on those three repositories. When it finds new work, it opens an issue labelled `fork-watch` with links to it, or
comments on the last one while that is still open. These are only
suggestions: nothing is merged. It leaves out commits NicholasBly already has, bot commits, commits that change
no code (only documentation, pictures or the Homebrew listing), private forks and copies uploaded as new
repositories. Commits left out for changing no code are still listed, folded, at the end of the next issue, if
one opens within 30 days of the commit; on their own they open none.
</details>

## 🤝 Contributing

I make this app alone, in my spare time. If you can and want to help, you are welcome, and a clear bug report helps as
much as code does.

- 🐞 **Found a bug?** Open a [bug report](https://github.com/foxi69/youtube-webos/issues/new?template=bug_report.yml):
  what happens, on which TV, and the steps that make it happen. A phone video of the screen helps the most.
- 🔧 **Can you fix something?** Send a pull request. Fix what bothers you, or pick one of the
  [open issues](https://github.com/foxi69/youtube-webos/issues). For anything bigger than a small fix, ask in an issue
  first. [AGENTS.md](AGENTS.md) tells you how to build, test and send it, with or without an AI tool.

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
