# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

## [Unreleased]

## Added

+ Queue: two new actions for a button of the remote (*Settings, Remote*). *Add to the queue* adds the focused video without its long-press menu. *Show the queue* lists the queued videos from any page, next first; OK plays the one you choose, and the others keep their order. *Clear queue* is its first row, with a bin and a line under it, and asks for a second OK. Hold OK on a video there to pick it up: Up and Down or the wheel move it, OK puts it down, Back puts it back where it was.
+ A second action for each colour button, for when it is held for 2 seconds (*Settings, Remote*: *Red, held* and the others). What one press does then waits until you let the button go. Buttons without a second action act at once, as before.
+ The colour buttons can do one thing in a video and another on every other page: *Red, outside a video* and the others (*Settings, Remote*). By default they do the same everywhere. The settings can then open with Green on Home, for example, while Green does something else in the player. If no colour or number button opens them with one press in either place, Green does again, and the message at the start says "in a video" when the button opens them only there.
+ Six more buttons can have an action (*Settings, Remote*): Channel up, Channel down, Stop, Info, List and Guide, for remotes that have them. Not every TV passes them on to apps, and on *None* they do what they did before.
+ Four actions for the buttons (*Settings, Remote*) that open a page from anywhere with one press: **Open Subscriptions**, **Open History**, **Open Watch later** and **Continue the last video**. Pressed over a video, the page opens and Back leads back to the video, which goes on where it was. *Continue the last video* opens the one you left last before its end, from where you left it and with its playlist, also after the app was closed; while a video is open, it is the one before.
+ **Stop after this video**, an action for the buttons (*Settings, Remote*): at its end the video is paused on its last picture, and neither YouTube nor the queue goes on to the next one. Play goes on from there. It is also the last step of the *Sleep timer*, after 120 minutes, unless the video repeats.
+ **Live chat** (*Settings, Player*, *Shown* by default): on *Hidden*, a live stream opens without its chat and without the button for it. The whole picture is free, and the TV no longer asks for new messages every few seconds. *Comments* on a button of the remote then says that the chat is hidden.
+ **Chat side**, **Chat size** and **Chat background** (*Settings, Player*): a live stream's chat can stand on the left, be drawn at 80% or 65%, and let the video show through behind its messages. On the left it goes away while the player's bar is up, as the title and the buttons are there. By default it is as YouTube draws it.
+ **12 or 24 hours** (*Settings, Appearance*, *As the TV* by default): the clock in the corner and the time a video ends in *12 hours* or *24 hours*, whatever language the TV is set to.
+ *Translate to* (*Settings, Subtitles*) has 15 more languages: Catalan, Estonian, Latvian, Lithuanian, Hebrew, Persian, Urdu, Bengali, Tamil, Telugu, Malay, Filipino, Traditional Chinese, Swahili and Afrikaans.
+ The video queue is kept until you play it or clear it, also when the app is closed. Nothing of it starts by itself: it goes on at the end of the next video, or with the player's next button. With *Settings per account* (*Settings, App*) on, each account has a queue of its own, and a guest's is not kept.
+ **Menus go darker** (*Settings, Appearance*, off by default): when no key is pressed for 15, 30 or 45 seconds, YouTube's pages and the settings go dark, to spare an OLED screen. Any key, a click or a move of the pointer brings the light back, and the key does its work as usual. Never while a video or a preview plays, or while there is a code for your phone on the screen.
+ **Only after a key press** (*Settings, Appearance*, off by default): the clock in the corner goes out 10 seconds after the last key, to spare an OLED screen, and comes back with the next one.
+ *Start page* (*Settings, Browsing*): besides *Home*, *Subscriptions*, *Library* and *History* you can pick any other page of YouTube's left menu: *Music*, *Live*, *Gaming* and so on. If YouTube takes the page out of its menu, the app opens on Home.
+ **On Subscriptions** (*Settings, Home feed*, *Same as elsewhere* by default): Shorts, live, upcoming and members-only videos, Mixes, watched and repeated videos can each be shown or hidden on Subscriptions alone. Shorts can go from Home and the other pages and stay on Subscriptions, for example, or the other way round.
+ *Blocked channels* and *Words in the title* (*Settings, Home feed*) and *Never skip on* (*Settings, SponsorBlock*): OK on the text box opens a keyboard on the screen, with the letters of the language YouTube or the TV is set to. On webOS 26 no letters could be typed there.
+ **Next Short by itself** (*Settings, Player*, off by default): at the end of a Short the next one starts, not the same one again. While the comments, a menu or the settings are open, and after an hour without a key, the Short repeats as before.
+ **Longer than** (*Settings, Home feed*, off by default): takes out videos longer than 30 minutes, 1, 1.5, 2, 3 or 4 hours. A stream that is live now has no length: it stays.
+ **Films to buy** (*Settings, Home feed*, *Shown* by default): on *Hidden*, films you have to buy or rent first are taken out. Free films stay. YouTube's own store, its Films page, History, Library and your playlists keep all of them.
+ **Words in names too** (*Settings, Home feed*, off by default): the words of *Words in the title* also take out videos of a channel with one of them in its name, and rows of Home with one in their name. A channel's own page and your playlists stay whole.
+ **Rows on Home** (*Settings, Home feed*): hides whole rows of Home and of its topics, such as Gaming, by their name. "Hide row" in the long-press menu of the first videos of a row (*More in the long-press menu*) adds the row. A row comes back when you take it off the list.
+ **Show hidden videos**, an action for the buttons (*Settings, Remote*): everything *Home feed* hides is there again, and a search is made without the filters of *Search*, until you press it once more. Ads stay out. It ends too when you change one of these settings or start the app again.
+ **Numbers in playlists** (*Settings, Browsing*, off by default): every video of a playlist shows its place in the list, in the corner of its picture, on the playlist's page and in its row under the player. Where removed or private videos are missing from the page, that part of it has no numbers.
+ **Whole sentences** (*Settings, Subtitles*, off by default): automatic subtitles come a sentence at a time and stand still, where YouTube lets them roll in word by word. A sentence shows from its first word until the next one begins, or for 2 seconds after its end. A long one comes in parts, cut at a comma or a pause. It works for automatic translations too. Uploaded subtitles and those of live streams stay as they are.
+ **Clock face** (*Settings, Appearance*, *Digits* by default): the clock as a dial with hands, as flip cards or in seven segments. These show the time only, without the date.
+ **Clock corner** (*Settings, Appearance*, *Top right* by default): the clock can stand in any of the four corners. At the bottom it goes away while the player's bar is up, and stands at the top while a live chat is on its side.
+ **When the video ends** (*Settings, Appearance*, off by default): beside the clock, for example "ends 21:10". It follows a pause, a jump and the speed. Not on live streams.
+ **Start the video over**, an action for the buttons (*Settings, Remote*): the video plays from its first second again, also while it is paused or at its end. A live stream starts from as far back as it goes.
+ **Restart the app** (*Settings, App*), for the settings that apply from the next start, such as *Start page* and *Left menu*. Your account, your video queue and *Continue the last video* stay; a running sleep timer is off afterwards.
+ When YouTube does not play a video, a message says why: YouTube's own word for it (*LOGIN_REQUIRED*, say), the number of the error, and whether the video is protected (DRM). Please add it to a bug report.

## Changed

+ YouTube's pages take less work to load: the app asks YouTube for its answers in their short form, and its own look through them is quicker. In desktop Chromium, a video's page takes a third less time to read on Chromium 132 (webOS 26) and 53 (webOS 4), and a quarter less on 38 (webOS 3).
+ Moving through rows of videos, starting a preview and moving along the seek bar take the TV less work, as the app looks at less of the page each time. With DeArrow, the titles of a new list are ready sooner. In desktop Chromium, the app's look through the page as a preview starts takes less than a third of the time it took on Chromium 132 (webOS 26), and about a quarter on 53 (webOS 4).
+ webOS 3 and 4: rows of videos take less work to draw, as their titles are drawn in the plain way. On webOS 4 YouTube's own thumbnails are too, which also takes less memory. On webOS 3 a title can be up to 1.2% wider.
+ The app starts faster. On webOS 25 and 26 the TV read the whole app twice at every start, now once. On webOS 3 the first page no longer waits for Google's fonts before it shows. In desktop Chromium, the app's own part of the start takes a third less time on Chromium 132 (webOS 26), and a quarter less on 53 (webOS 4) and 38 (webOS 3).
+ Playback speed: at any speed but 1×, stretching the sound takes far less of the TV's processor, on the same thread that draws the menus. In desktop Chromium, all the work on the sound takes about a quarter of the time it took on Chromium 132 (webOS 26), and about a ninth on 53 (webOS 4). The pieces of sound fit together as well as before. The app also copies the sound once less on its way to the TV.
+ Playback speed: the buttons of the remote that name a speed (*Speed 1.25x* to *Speed 2x*, *Speed 1x or last*, *Speed back to 1x*) change it at once. They waited 0.8 seconds for another press first. *Speed up* and *Speed down* still wait, so two steps are one change. Pressed while a video is still loading, all of them leave it at the speed shown, and pressed less than a second before the next video starts they no longer load that one a second time.
+ *Fast forward*, *Rewind*, *Left and Right jump* and *Wheel seeks* (*Settings, Remote* and *Player*): a single jump happens with the press. It waited a fifth of a second in case another one came. Of quick presses and a held key the first jumps at once, the rest add up to one more jump, and the message also says where it leads: "Skipped +30s · 12:40". A few presses of *Rewind*, each within about a second of the one before, get you back to before a part that SponsorBlock just skipped. Unless they came very quickly, each one landed in the part and was skipped to its end again.
+ SponsorBlock: a video you open again skips its parts from the first moment, as the app remembers the parts of the last eight videos until it is closed. An intro played until the server had answered. When no server answers as a video opens, on a TV just switched on for example, the app goes on asking for two minutes. It gave up after 6 seconds and asked again only 5 minutes later.
+ SponsorBlock: when less than half a second of a part is left, it is no longer skipped. Loading at the new place took longer than what was left.
+ *Mark all-ad videos* (*Settings, SponsorBlock*): the word before the title is black or white, whichever reads better on its colour. On the green of a sponsor it is black now, and black words have no shadow.
+ DeArrow: when the app starts, videos that were in your lists before have their DeArrow titles from the first moment, on Home above all. What DeArrow said about the latest 1000 videos now stays on the TV; switching DeArrow off deletes it. A title viewers have written since comes without closing the app: a video that had neither a title nor a picture from viewers is asked about again after 12 hours, any other after 3 days.
+ DeArrow and *Original titles* (*Settings, Browsing*): the title over the player's controls is the same as on the video's tile. It was YouTube's own there, and still is in the video's Description. When the controls come up before the new title is known (of a video opened from another app, say), they show YouTube's, and the new one the next time.
+ DeArrow and *Original titles* (*Settings, Browsing*): while you move through the rows with the arrow keys, the app leaves the titles and pictures alone until the rows stand still, for 1.5 seconds at most. After a long video or a long pause, a question the server never got is sent once more: the first list kept YouTube's titles for a minute or longer.
+ *Translate to* (*Settings, Subtitles*): when YouTube refuses to translate, the subtitles in the original language show instead, and a message says so. Before, there were none at all. With *When a video starts* on *Translated*, videos start with the original ones for the next hour; a translated track you pick in YouTube's menu is always asked for.
+ *AI videos* (*Settings, Home feed*): on *Marked*, a video already found to be AI has its badge at once, and the app asks YouTube about it again after a week, not at every start. On *Hidden*, it stays out of the Shorts player too. The ones found so far are looked up once more. The badge no longer shows on the wrong video for a moment while you move along a row.
+ *More in the long-press menu* (*Settings, Browsing*): after "Not interested", "Don't recommend channel" or "Block channel" the video goes from the page at once. After "Block channel" it stays on the channel's own page and in playlists.
+ *Blocked channels* (*Settings, Home feed*): a search for a blocked channel no longer shows the row of its newest videos and podcasts. The rest of its results went already.
+ *Dislike count* (*Settings, Player*) is cut and not rounded, as YouTube does with the likes beside it: 4.3K, 12K, 1.9M. The same counts read 4.4k, 12.9k and 2m. When Return YouTube Dislike answers without a count, a dash stays there, not a 0.
+ *Most replayed graph* (*Settings, Player*): a short peak is drawn at its full height. It stood up to a quarter too low, and the line on top of the highest one was cut in half.
+ The settings: each topic opens on the row you left it on, as long as the app runs. It went back to its first row each time. Each change you make takes the TV less work, as the screen is drawn once for it, not twice, and only what changed is drawn again.
+ *Look by itself* (*Settings, App*): the app also looks for an update when it comes back from the background, still once a day at most. It only did so when it started, so a TV that keeps the app open for days never told you of a new version.
+ *Fast forward*, *Rewind* and *Left and Right jump* (*Settings, Remote* and *Player*): held down, they go faster and faster. With steps of 10 seconds an hour's film takes about 10 seconds to cross; it took 43.
+ *Fast forward*, *Left and Right jump* and *Wheel seeks* (*Settings, Remote* and *Player*): a jump forward stops 5 seconds before the end of the video, or before the part SponsorBlock skips there. It could take you into the next video. From there the next press goes past the end, as before.
+ With a search result chosen, a number button does the action it is set to, if that works there; until now all numbers were typed into the search. On the search bar, its keyboard and the suggestions, and with no action set, numbers are typed as before.
+ *OLED care* (*Settings, Appearance*): the white frame round a Short goes out 4 seconds after the last key, and the next key brings it back.
+ *Blocked channels* and *Words in the title* (*Settings, Home feed*) and *Never skip on* (*Settings, SponsorBlock*): a name you take out stays in its line, marked, until you leave the list. OK puts it back in its old place.
+ *Preview opens the video* (*Settings, Browsing*) is a time to choose: 5, 10, 20, 30 or 40 seconds of the preview. What was *On* is *40 s* now. The video no longer opens behind the settings, and when you come back from it, it does not open again by itself.
+ *Comments at the end* (*Settings, Player*) opens the comments with autoplay on too. 5 seconds after you close them the next video starts, unless you press a key in between.
+ The message after a SponsorBlock skip has an edge in the colour of the part on the seek bar, so you see at a glance what was skipped.
+ *Sound only* on *Picture not downloaded* (*Settings, Picture and sound*) counts for songs from an album too: YouTube shows only their cover, and the picture hidden behind it is no longer downloaded.
+ *Sound only saves data* (*Settings, Picture and sound*) is now called *Sound only*, with the choices *Picture hidden* and *Picture not downloaded*.

## Fixed

+ The *Comments* action of a button (*Settings, Remote*) works on Shorts too. It said "Comments Unavailable".
+ *Left menu* (*Settings, Browsing*) lists *Shorts* too, so they can be taken out of the menu alone. They were missing where YouTube opens a Short straight from the menu.
+ Playback speed: after another input or app, the video goes on at the speed it had. It fell back to 1×, with "Playback speed not available for this video".
+ *Block this video's channel* and *Never skip on this channel* on a joint video take the channel that uploaded it. They took all its channels as one name, so the uploader's other videos stayed.
+ *DeArrow*: a video whose picture YouTube translated gets the better title, picture and mark on the screen too, and YouTube's own back when you turn them off.
+ With *Animations* (*Settings, Appearance*) off, YouTube's own side lists (its language list, for one) take the arrow keys again.
+ *Live videos* (*Settings, Home feed*) on *Hidden* takes the live radio stations YouTube marks *Station* out too.
+ The clock with *Clock background* on *Faint*, or with *OLED care* (both *Settings, Appearance*), can be read over a white picture too.
+ *Skip or go to highlight* on a button of the remote (*Settings, Remote*; the blue one from the start), pressed just after a skip, also takes back a skip the TV came out of early, in the part again. It did nothing then.
+ *Next video* on a button of the remote (*Settings, Remote*): when YouTube has no next video (its own Next button is not there then either), a message says so. Before, nothing happened.
+ *Thumbnail size* (*Settings, Browsing*) under 100%: a row that was scrolled to the side stands in line with the others when you come back to it from another page.
+ Playback speed at 0.25× and 0.5×: a video in VP9 no longer stops there.
+ Playback speed on webOS 23: a video with Opus audio has its sound at every speed, not only at 1×.
+ *Scroll long titles* (*Settings, Browsing*) on webOS 4: the title scrolls. It lost its "…" and stood still.
+ *Less tracking* (*Settings, App*) and the previews kept out of the watch history, on webOS 3 to 5: YouTube takes a stopped report as sent. It got an error instead.
+ Playback speed: after two quick jumps in a video the sound no longer starts before the picture.
+ Playback speed: between 1× and 2×, the sound no longer drops out again and again for a fifth of a second in the first seconds after a jump or a pause. A webOS 26 TV starts some videos slower than the speed each time, and the sound ran ahead of the picture. It now goes at the pace of the picture, and comes up to the speed with it. From the second jump in such a video on, it changes its pace together with the picture.
+ Playback speed: going above 1× loads a 1440p or 4K video once, not twice. The change took 7 to 10 seconds on a webOS 26 TV, now 4 to 6.
+ *Search over the video* (*Settings, Player*): the TV's screensaver no longer starts over the video while the search stays open.
+ *Search over the video* (*Settings, Player*): *Sound only*, *Repeat the video*, the subtitles you turned off, the playback speed and the picture quality stay as they were while you search. SponsorBlock goes on skipping, the time watched beside the clock goes on counting, and the way back no longer jumps to the video's highlight again.
+ *Best quality* (*Settings, Picture and sound*): raised while a video plays (say from *Up to 480p* to *Max*), it no longer does nothing now and then.
+ *Best quality* (*Settings, Picture and sound*): a video opened again later gets its best quality again. A quality you pick yourself on a video opened from its playing preview stays. On webOS 25 and newer, a long live stream no longer jumps to a wrong place when the quality changes, and a preview that has stopped on Home is not started again.
+ *Show chapters* and the chapter skip: with the player's buttons on screen they no longer press the button in focus. On webOS 3, a click with the Magic Remote on a chapter goes to that chapter.
+ *Sleep timer*: when it runs out between two videos, the next one is paused too.
+ *Shorter than* (*Settings, Home feed*) and the time left on a playing preview also work in the languages that write a length as 3.10 (Finnish, Danish, Indonesian, Sinhala). The playlist you play keeps its short videos in its row under the player.
+ *More in the long-press menu* (*Settings, Browsing*) also works on the videos of a playlist's page.
+ *Translate to* (*Settings, Subtitles*): a video's own subtitles in simplified Chinese or Norwegian are found under their other codes too, so no translated copy comes beside them.
+ Feed filters, DeArrow and *Sharper thumbnails* (*Settings, Browsing*) also work on the pages you have already had open, as soon as the settings close. YouTube shows a page again for 20 minutes without loading it, and until then they did nothing there. A channel blocked from the long-press menu goes from those pages too. *Keep the chosen row's size*, *Preview opens the video* and *Previews in playlists* (*Settings, Browsing*) no longer wait for the next start.
+ *Reload the page* with a button of the remote also reloads a search. It did nothing there.
+ *Repeated videos* (*Settings, Home feed*): a video of Home's first rows no longer comes again in the rows that load further down.
+ *Uploaded* (*Settings, Browsing*): older videos no longer show in the search. YouTube sends some among the new ones.
+ *More in the long-press menu* (*Settings, Browsing*) and DeArrow also work on the songs in the search. On Home the menu has YouTube's own "Go to channel" again.
+ A playlist opened from outside the app: SponsorBlock, the dislikes and *Translate to* (*Settings, Subtitles*) work on its first video too.
+ Like with a button of the remote, as a guest: the app no longer says "Liked", as YouTube asks you to sign in instead.
+ *Video codec* (*Settings, Picture and sound*): its message says that the codec changes with the next video.
+ The Library: *Shorts*, *Blocked channels* and the other filters that work there (*Settings, Home feed*) take videos out of its first part too, and of each of its tabs. They only did so further down. *Sharper thumbnails* (*Settings, Browsing*) reaches its first part too.
+ With *OLED care* on (*Settings, Appearance*) and *Remove black text boxes* off (*Settings, Player*), a Short was black and only its sound played, on a TV that YouTube puts in memory saving mode. Its picture shows again.
+ *Thumbnail size* (*Settings, Browsing*) below 100%: when an arrow key was pressed while a page loaded, a row could stay a little too wide, and its end went past the right edge of the screen.
+ SponsorBlock: the coloured parts on the seek bar are as tall as the bar while it has the focus. On a video without chapters they covered only its upper half.
+ What's new: the names of settings show in italics, not between asterisks, and its marks have the colours of the chosen theme.
+ DeArrow: after a long time of browsing, a page you go back to keeps its DeArrow titles and thumbnails. On webOS 3 and 4, emoji in a DeArrow title show, and the title no longer stays on another video's tile.
+ *Settings per account* (*Settings, App*): a guest picked again on "Who's watching?" starts from the defaults. The changes of the guest before stayed until the app closed.
+ *Settings per account* (*Settings, App*): after a change of account while a video plays, the next video opens at that account's own speed, also when it starts by itself.
+ The same voice search twice in a row opens the search again. The second one did nothing.
+ *Sign in by itself* off (*Settings, App*): when a voice search or a cast brings the app back from the background, "Who's watching?" comes first and the video plays after it. It went to Home and the video was lost. A playlist opened from another app waits for it as well.
+ On webOS 26, Back on "Who's watching?" closes the app again. YouTube also closes itself there 20 minutes after you pause, unless *Stay open when paused* (*Settings, App*) is on. Both did nothing.
+ The memory limit of the player on webOS 3 and 4: it no longer starts to remove played video while the video seeks. It goes on after the seek, or after about 30 seconds when the seek does not end.
+ The memory limit of the player on webOS 3 and 4: it no longer starts to remove played video while video the player has already sent still waits to go in. That removal came late, and the player's next step could fail with an error.
+ The memory limit of the player on webOS 3 and 4: video that had to wait while played video was removed could go in damaged, and playback stopped with an error. It goes in whole now.
+ Playback speed: at any speed but 1×, the app no longer makes a needless copy of the video data on its way to the TV, and it changes the speed of the picture in whatever form the player hands that data over.
+ Playback speed: at any speed but 1×, the sound comes back about a second after the TV's sound output has stopped by itself, for example after a while without sound. It stayed silent. If the output cannot be started again, the video goes on at 1× with its sound.
+ Playback speed: at any speed but 1×, a sound that has drifted a little off the picture (up to about a quarter of a second) comes back to it without a click or a short silence, by playing a little faster or slower for a moment at the same pitch. It no longer clicks when it stops at a pause, a jump or a change of speed, is not heard twice after a jump on a busy TV, and stays in step after a gap in the sound. On webOS 23 and newer it goes on while the TV is busy for nearly a second.
+ Playback speed on webOS 4: every video played at a speed other than 1× kept a part of the TV's memory until the app was closed. That no longer happens.
+ Playback speed: at any speed but 1×, the sound goes on if YouTube's player changes to another audio format in the middle of a video, and the speed stays if it changes between WebM and MP4. The sound was silent for all that was loaded ahead, and the speed fell back to 1×. If the player keeps two videos in one stream (webOS 6 and newer), the sound of the first no longer runs over the start of the second, and on webOS 23 and newer the second has its sound.
+ A video keeps its place and its subtitles while it opens, or loads again for another speed or for *Sound only*, however soon the next button follows. It could start again from its beginning, or lose the subtitles. *Fast forward* and *Rewind* count then too: the message said "Skipped +5s", but the video went on from where it was. A jump forward on YouTube's own seek bar is no longer taken back either.
+ *Best quality* (*Settings, Picture and sound*): about once a month, a video started below its best quality and was loaded again to get there. That no longer happens.
+ Playback speed above 1×: a quality you picked in YouTube's menu more than 30 days ago no longer holds the picture down. YouTube forgets such a pick after 30 days, and now the app does too.
+ SponsorBlock: when the TV comes out of a skip too early, inside the same part again, the skip no longer repeats without end. It is made once more, and then the rest of that part plays. A part from the very start of a video and *Highlight* on *Go straight to it* (*Settings, SponsorBlock*) wait until YouTube itself has got to the place where you left off. YouTube's player could stand there without end.
+ SponsorBlock with *Repeat the video* and *Skip only once* (*Settings, SponsorBlock*): every round is skipped like the first. Nothing was skipped from the second round on. The same goes for a video played again after its end.
+ *Parts that only mute* (*Settings, SponsorBlock*): the sound goes off and comes back at the right moment, at every playback speed. Both could come up to a quarter of a second late, longer than many a muted word.
+ SponsorBlock: when you jump into a part yourself, the skip to its end can be taken back like any other (with Blue by default). A jump you make right after *Highlight* on *Go straight to it* (*Settings, SponsorBlock*) stays: in the first four seconds it was taken back. "Highlight available" names the button that has *Skip or go to highlight* on one press (*Settings, Remote*), not always Blue.
+ Queue: the player's own next button, and *Next video* on a button of the remote, play the next video of the queue. They went past it, to a video YouTube recommends. The player's previous button goes back to the video before, and the next button then leads to the one you left. A button pressed right at the end of a video no longer skips the queued one that is about to start.
+ What you set for a video stays when you open a page over it, a channel's for example, and come back with Back: *Repeat the video*, *Sound only*, and, as long as no preview has played on that page, subtitles you changed by hand while *When a video starts* (*Settings, Subtitles*) is on *Off* or *Translated*. SponsorBlock then still knows which skips you took back. All of it was lost with the page.
+ Yellow on the search results goes back to the search bar, while no action is chosen for it (*Settings, Remote*). It opened YouTube's voice search there. Pressed on the search bar it still does.
+ Fast forward, rewind, next and previous chapter, speed up and down and the *Sleep timer* on a button or number key of the remote: two quick presses count as two also while the app is busy, as when a video loads. The second one could be lost.
+ *Sleep timer*: it ends at its time also when the TV was off or another app was open in between. One that had not run out when you turned the TV off no longer pauses a video the next day.
+ webOS 3: a button held down for longer than two seconds does its action once. It did it again every two seconds, so the *Sleep timer* went on a step and the *Black screen* went off again.
+ The app asks the TV to keep its screensaver away from a playing video or Short also after the TV has closed the app by itself, from a live stream or a premiere about to start (2 minutes before its time to 10 minutes after it), and from the *Black screen*, also when the video is paused or over. On webOS 25 and 26 an app cannot ask this. When the picture stays frozen as you play on after a screensaver, the app's push that brings it back now goes a little forward, not to the very same spot.
+ *Black screen* (a button of the remote, Red by default) ends when you leave the app or turn the TV off, so the app no longer comes back black. Any button, or a click of the Magic Remote, brings the picture back and does nothing else: OK paused the video in the dark, and Green opened the settings there.
+ *"Most relevant" row* and *Top live games* (*Settings, Home feed*): on *Hidden*, the rows go in every language. They only went in English and Hungarian.
+ *Blocked channels* (*Settings, Home feed*): when you open the page of a blocked channel, its videos are there, and a playlist keeps all its videos, also in its row under the player (a Mix still goes without them). The page was almost empty, and so were its playlists. On other pages, Shorts that name their channel only in the long-press menu go too, and so does the tile of the channel itself.
+ *Words in the title*, *Blocked channels* and *Older than* (*Settings, Home feed*) also work on films and on the tiles of the big carousel. When the filters take every video out of the next part of a row, the row goes on loading. It ended there. It still ends after three such parts running.
+ *Shorts* on *Hidden* (*Settings, Home feed*): the tile *Shorts* at the foot of a channel goes too. It opened an empty page.
+ *Ads* (*Settings, Home feed*): the "Includes paid promotion" notice also goes when YouTube sends it with the watch page. YouTube's own notice on videos made with AI stays.
+ *Sharper thumbnails* (*Settings, Browsing*) also sharpens the pictures of playlists in the search.
+ *Carry the preview on* (*Settings, Browsing*) and *Shrink beside menus* (*Settings, Player*): they stay on when YouTube starts after the app. They went off until YouTube had its settings from the server.
+ DeArrow: a title with "<" in it, as in "I <3 this", shows it. A quotation mark stood there.
+ *Translate to* (*Settings, Subtitles*): the translation is made from the uploaded subtitles in the language spoken, else from the uploaded English ones, and from automatic ones last. On a video that is also dubbed, only those for the sound it starts with count. It was made from the first uploaded ones in the list, whatever their language, or from the dub's words while the original sound played.
+ *When a video starts* on *Translated* (*Settings, Subtitles*): a video opened within a second of the start of its preview gets its subtitles too. It had none.
+ *Delay* (*Settings, Subtitles*) set to earlier: a line at the start of the video that is over by then no longer stays on the screen for 5 seconds, and the words of the first automatic line come in step with the sound.
+ *Subtitles* with a button of the remote, while *Translate to* (*Settings, Subtitles*) is *Off* and YouTube's player has no choice of its own: on a TV set to Traditional Chinese, Norwegian or Hebrew it turns on the video's subtitles in that language. It could turn on others.
+ webOS 3 and 4: *Clock* (*Settings, Appearance*) and the time a video ends show the TV's own time. In a country that has changed its time since 2016 they could be an hour off: in Türkiye the clock was an hour behind all winter.
+ *Time left* (*Settings, Player*): at normal speed the time played and the time left add up to the video's length. They were often a second out.
+ *Best quality* (*Settings, Picture and sound*): *Up to 480p* no longer leaves out the 480p of some upright videos, nor *Up to 2160p* the 2160p of some 360° ones. They played a step lower.
+ *Original language* (*Settings, Picture and sound*): Shorts play in their own language too. They stayed dubbed.
+ The memory limit of the player on webOS 3 and 4 no longer loses a piece of the video in two cases. On webOS 4, a piece that waited for a removal and then finds no room goes in once there is some. On webOS 3, played video is no longer removed while only a part of the next piece is in, unless the rest takes longer than about 30 seconds. The picture stopped where the piece was missing.
+ Links to a video from a phone, another app or home automation (youtu.be, m.youtube.com, vnd.youtube, a Short, a live stream) open the video, with its playlist or its start time. Most of them opened Home. A video or a voice search asked for while the app still waits for the internet opens once the TV is online. It could end on YouTube's error page, or on Home when the app's icon was pressed meanwhile.
+ An update installs the newest version: when the last look is more than ten minutes old, or the last installation failed, the app looks it up again first. It could install an older one, or the same broken package again and again. *App version* (*Settings, App*) and the "Update available" window show the same installation and how far it is; when the Homebrew Channel is silent for two minutes, a message says so and you can try again.
+ "Update available" and What's new: an OK meant for YouTube, pressed or held just as the window comes, no longer starts the update or closes the notes. The window opens once no button was pressed for two seconds.
+ *Sign in by itself* (*Settings, App*): "Who's watching?" no longer shows for a moment at the start: the app answers it at once. It noticed the question up to a second late.
+ What your TV cannot do is greyed out in the settings: a codec it cannot play in *Video codec* (*Settings, Picture and sound*), and *Speed menu* and *Remember the speed* (*Settings, Player*) on webOS 3. They could be picked there and did nothing.
+ *Type with a keyboard* (*Settings, Browsing*): with YouTube's on-screen keyboard in Arabic, Greek, Hebrew, Thai, Vietnamese or the Chinese of Taiwan and Hong Kong, Enter now searches. Space types a space in these and in Korean, on TVs where YouTube does not take the keyboard's keys itself.
+ Subtitles are asked for once more, 2 seconds later, if YouTube's server had an error or the network dropped the request. YouTube asks only once and then shows none for the rest of the video. A server error also counted as YouTube refusing to translate, which put the original subtitles on for an hour.
+ *Block this video's channel* (*Settings, Home feed*, *Blocked channels*) blocks the channel it names, also when the next video has started behind the open list.
+ webOS 3: an OK held down on a switch in the settings turns it once. It could turn it back after 2 seconds.
+ The settings run from left to right also when YouTube is in Hebrew or Arabic. Their rows and buttons were the wrong way round.
+ With the *Black screen* on, Shorts no longer go back two videos every half hour.
+ *Sleep timer*: when it runs out between two Shorts, the next one is paused too.
+ The red bar of the video you just watched is on the video's tiles as soon as you go back. It took up to 20 minutes, until YouTube loaded the page again.
+ With *OLED care* on (*Settings, Appearance*) the page YouTube shows for a song from an album is black, and its cover dimmed. It was in the colour of the cover.

## [1.0.1] - 2026/12/21

Mostly fixes for 1.0.0: previews on webOS 22 to 25, *Colours* with *OLED care*, playback speed, SponsorBlock, DeArrow and *Settings per account*, and the memory limit of the player on webOS 3 and 4. A few small additions come with them: **Search over the video**, two more button actions and a clock that stays out of the menus. Your settings from 1.0.0 are kept. One package for every TV, as before.

## Added

+ Two more things a button can do: **Next video**, as the player's own Next button, and **Stats for nerds**, on and off.
+ **Search over the video** (*Settings, Player*, off by default): Yellow opens the search and the video plays on behind it. Yellow again returns to the video.
+ **Not in the menus** for the clock (*Settings, Appearance*): it stays away from Home, Search and the other pages, and shows only with a video.
+ A drawing beside every setting whose effect can be seen, in all topics: *Home feed*, *Browsing*, *Picture and sound* and *Appearance* had none beside their rows.

## Changed

+ "Back to the last skipped part": pressed again in the first 3 seconds of that part, it goes one part further back, as with "Previous chapter". It was 2 seconds.
+ Next and Previous chapter show the name of the chapter they go to, for the video's own chapters too. Only *Viewers' chapters* were named before.

## Fixed

+ *Colours* works with *OLED care* on too: Blue and Red stayed orange there. The background stays black.
+ *Thumbnail size* on webOS 22 to 25: a preview plays at the size of the smaller thumbnail and on it, not bigger behind it, also after going back from its video.
+ A preview with sound over a black or still tile after going back from a video: the video plays on in its tile, and *Fix black previews* now takes care of that one too.
+ DeArrow, after a long time of use: titles and thumbnails still on the screen no longer go back to the original ones for good once about 1000 videos have been seen.
+ DeArrow: a thumbnail the viewers chose that did not load is asked for again, twice.
+ SponsorBlock: with *Look for new parts* off, a video no longer goes without skips when both servers fail at its start. They are asked again until one answers.
+ Sharper thumbnails: what Smooth learned is no longer thrown away when the app was started on Off.
+ DeArrow, random frames: when the server could not be asked for a video's frame, it is asked again when the video is shown a minute or more later, not left on the start frame for good.
+ Playback speed: the app's own sound player is closed once the video is, and no longer runs on until the next one.
+ Emoji in titles on webOS 3 and 4: when a tile gets another video's title, the emoji and the text after it from the one before are gone.
+ SponsorBlock, *Skip only once*: a part whose skip stopped at a part you skip by hand inside it is skipped to its end after that one, not left to play.
+ SponsorBlock, *Look for new parts*: parts that were all removed on the server while the video plays are no longer skipped.
+ Typing in the search with a keyboard: after an arrow key, Enter (or OK) opens what the arrow went to. It searched for the typed text.
+ *Sign in by itself* (*Settings, App*) can be changed with *Skip the questions* off too: its Off was in force there, with no way to turn it back.
+ Playback speed: rewinding many times at a speed other than 1x no longer fills the memory with sound that was already decoded.
+ Playback speed: the same speed picked again right after "Playback speed not available for this video" no longer plays without sound.
+ Playback speed: a live stream is not loaded again when the speed goes back to 1x.
+ DeArrow: a video whose first lookup failed gets its title and thumbnail once the server has answered.
+ DeArrow on webOS 3 to 5: the thumbnails the app draws itself, and the Blank one, no longer end in a part old browsers could not read.
+ *Watched videos* set to hidden: the row of the playlist that is playing stays whole.
+ What's New and the update window: a held OK or Back that closes it no longer goes on to YouTube behind it.
+ *Settings per account*: an account whose settings were lost from the TV's storage gets them back from the copy, not a new set over it.
+ Next and Previous chapter: with the comments or the description open, or the video over, they no longer press OK on what is in focus.
+ Sharper thumbnails: a server error is no longer remembered as "this video has no sharper thumbnail".
+ *Most replayed graph*: it no longer shrinks to one end of the bar when the video before was of another length.
+ AI label: a lookup that failed is tried again by itself, also when nothing moves on the screen.
+ Previews kept out of the history: the video playing behind *Search over the video* still counts as watched.
+ webOS 3 and 4: the memory limit of the player no longer gets in the way of the player's own clean-up and the end of the video.
+ DeArrow, *Remove Emojis and Fancy Text* on webOS 6 and newer: a title with a long row of joined emoji no longer holds the app up.

## [1.0.0] - 2026/12/19

⚠️ **Breaking change: your settings are not carried over from 0.12 or older.** This version stores its settings under new names and does not read the old ones, so every setting starts at its default. Note what you changed before you uninstall the old app.

⚠️ **Important: uninstall the old app first, then sign in to the new one and set it up.** Uninstalling the old app later signs you out of the new one too and clears its settings: the TV empties the storage the two share (checked on webOS 26).

YouTube Foxtended is an app of its own now, with one package for every TV. It installs beside the old app, not over it. The old app offers 1.0.0 as an update too; its Update button also puts the new app beside the old one, and the offer stays until the old app is gone.

The settings are a new screen too: every setting of the old one is there, under a shorter name and with a line on what it does.

## Added

+ **A new settings screen**, on Green as before. Ten topics on the left (Home feed, Browsing, Picture and sound, Subtitles, Player, SponsorBlock, DeArrow, Remote, Appearance, App) and an Overview of the most used settings; each setting says what it does, and a drawing shows the choice before you take it. Arrows and OK, or the Magic Remote: point at anything and click, roll the list with the wheel, close it with the X. Fox, Blue and Red stay, all of them also as Liquid Glass (Liquid Glass on) and in true black (OLED care on).
+ **Red sets a setting back** to its default, on its row in the settings. A list of channels or words asks for a second press first. The rows you have changed have their value in bold.
+ **A palette for the seek bar colours**: 24 colours to pick with the arrows, under the choices of each SponsorBlock part. A colour of your own from before stays to be picked.
+ **Parts in this video** (SponsorBlock): the marked parts of the video that is open, with their times, in the settings in place of the separate window.
+ **Ask, Thanks, Shopping** (Player, shown by default): Hidden takes the three out of the player's button row, from the next video on; works with Ads shown too. The Ask button was checked on a webOS 26 TV, the other two on what YouTube sends its TV app.
+ **Shrink beside menus** (Player, off by default): the video gets smaller and plays on beside the comments, Save, description and settings menus, instead of behind them, and is full screen again once the menu closes. It is YouTube's own mode, which its server turns on for some TVs and consoles but for no LG webOS version asked (3 to 26, 2026-12-15). Applies at once. Checked on a webOS 26 TV with the Save menu and the comments; older webOS versions are untested. Asked for in discussion #321.
+ **Text under them** (Browsing, With the thumbnail by default): Full size keeps the titles, channels and views as big as at 100% while Thumbnail size makes the pictures smaller. The rows get a little more room for the text, so fewer of them fit on the screen than with the small text. On Search the rows that show their text beside small pictures keep the small text. No effect at 100%; webOS 6 and newer, as Thumbnail size. Asked for in discussion #321.

## Changed

+ The app id is `io.github.foxi69.foxtended` (before: `youtube.leanback.v4`, which YouTube's own app has too), as webosbrew's repository asks. The TV's app list shows it as YouTube Foxtended. It stores its settings under names of its own, so the old app's settings are not carried over, and neither app changes the other's.
+ One package for webOS 3 and newer in place of the two (webOS 22+ and webOS 3-6). Both repository links, `repo.json` and `repo-webos22.json`, give it.
+ The Homebrew Channel lists the app with an icon of its own, a fox that is a TV. On the TV's home screen the icon stays as it was.
+ DeArrow: every Title style (Title Formatting before) works on webOS 6 too, not only Title Case.
+ The settings have new names, shorter and in plain words, and the switches that take something away say Shown or Hidden: Ad Blocking is **Ads**, Force Max Quality is **Best quality**, Bypass Nag Screens is **Skip the questions**, Auto Skip is **Skip**, Manual Skip is **Ask first**. The messages in the corner use them too (Black screen, Zoom, Sound only). The README lists them all.
+ Shorts, set to Hidden: a Short that opens in YouTube's Shorts player all the same is closed again, back to the page before it. A Short opened by its address plays as an ordinary video, and stays. The idea is from webosbrew/youtube-webos#515.
+ Type with a keyboard is no longer offered on webOS 25 and newer, where the TV does not pass a keyboard's letters to an app.
+ Ads, set to Hidden, also takes out YouTube's promo shelves (`promoShelfRenderer`) and the tiles marked as video ads (`TILE_CONTENT_TYPE_VIDEO_AD`). Neither showed up on the TV this was written with, so both go by their names in YouTube's data.

## Fixed

+ Sharper thumbnails (Max Thumbnail Quality before): the pictures of the search results and the newer Home rows no longer show squashed between black bars for a second or two before the better ones arrive (or for good, where a video has none).
+ Thumbnail size, signed out: a channel page's first tile is no longer cut off on its left, and a search with a single row of results gets the smaller tiles too. Both were seen in the layout YouTube gives a signed-out page on a computer.
+ Repeated videos, hidden: a playlist's row that a filter takes out by its title no longer hides its videos elsewhere on the page.
+ Thumbnail size is no longer offered on webOS 4 and 5: their browser engine left the tiles as big as they were and only moved the page about. A size set there has no effect any more.
+ Hiding ads and the other filters look inside the whole rows YouTube loads after the page (`appendContinuationItemsAction`, `reloadContinuationItemsCommand`): only single tiles were checked there, so an ad inside such a row stayed. A row left with nothing in it goes, as on the page itself.
+ Playback speed: a video opened from its playing preview for the second time keeps your speed too, instead of 1x. Turning the speed off on Home no longer loads the video you left there again.
+ SponsorBlock: going back to the last skipped part works when a shorter part lies inside a longer one (it was skipped again at once), and a long live stream shows no "Infinity:NaN:NaN" beside its time.
+ Video previews, Off: the first video on Home no longer starts playing as the app opens or another account is chosen. It could go on unseen, with sound, after you moved to another video.
+ Another account chosen: the first Home is filtered too. YouTube draws it before the app's script starts, so it could show an ad; now it is loaded once more. An ad can still show until then, about a second on the TV this was tested on.
+ What's new and the update window, with the Magic Remote's pointer: OK presses the button under the pointer. It pressed the chosen one too, wherever the pointer was.
+ The most replayed graph is asked for again a minute after a failed try, not only with the next video.
+ DeArrow: a mix or a playlist that shows the thumbnail of one of its videos keeps its own title and picture.
+ Dislike count on webOS 4: the description panel notices again that it is on the screen.
+ Recommended videos hidden, and the only video of your queue opened: no empty part is left under the player.
+ webosbrew's package check passes for webOS 3 too. It took a property named `class` in the app's script for newer JavaScript than those TVs know, though it is valid in the older one too.

## Build

+ The daily fork watch comments on its last report while that issue is still open, instead of opening another one.

## [0.12.0] - 2026/12/14

Video Zoom (Fit or Fill); Thumbnail Size, Keep the Focused Row's Size and Scroll Long Titles for the browse pages; Subtitle Look (colour, outline, background, opacity); No Subtitles on Videos in That Language; Previews on Playlist Rows and Previews Open the Video; the weekday in the clock; Clear YouTube's Player Data. The clock, the quality tag and Stats for nerds get a see-through dark grey look. Fixes: the hiss above 1× on webOS 4-6, webOS 26 recognised on upgraded TVs, LG's search opening videos with the right id and the account kept, Force Max Quality's Max reaching the top level, Remove Black Text Boxes keeping playlist backgrounds and thumbnails, the settings panel's scrolling, less style work while previews play. Ships both packages: `_webOS22+.ipk` for webOS 22 and newer, and the legacy `.ipk` for webOS 3-6.

## Added

+ **No Subtitles on Videos in That Language** (Player, off by default): with Subtitles When a Video Starts on Translated, a video whose sound is already in the Auto-Translate Subtitles language starts without subtitles, and YouTube's own track in that language goes too. The language is the one of the sound the video starts with, as YouTube's answer gives it: a dubbed video counts by its first track (the original with Prefer Original Audio over Dubbed), a video with one sound by its speech recognition subtitles. With neither, subtitles start as before. Asked for in discussion #302; the answer's audio track ids were read on a webOS 26 TV (2026-12-12).
+ **Clock in UI: Day, Date and Time** and **Full Day, Date and Time**: the weekday with the date and time, short or written out, in the TV language and in its order ("Fri, Dec 11, 10:45 PM" or "Friday, Dec 11, 10:45 PM"; Hungarian puts it after the date: "dec. 11., péntek 22:45"; asked for in discussion #302). Some languages shorten the weekday to one letter (Hungarian "P" for péntek), hence both. Off, Time and Date and Time stay as they were.
+ **Clear YouTube's Player Data** (About tab, two presses): for a TV that gets only low resolutions or buffers until the app is reinstalled (NicholasBly#138, discussion 220). It clears what YouTube keeps about its player and the TV: the bandwidth estimate, the quality cap the player sets after dropped frames, the video server it picked, the last quality, and the visitor id and checks YouTube recognises the TV by. The app restarts and removes them as it starts, before YouTube reads them. Every setting of this app and the signed-in accounts stay, unlike a reinstall. YouTube's server cookies and its IndexedDB databases are left, so it may help less than a reinstall; whether it helps is not known yet.
+ **Video Zoom** (Player, Fit by default) and the shortcut action **Video Zoom (Fit / Fill)**: Fill crops the picture to fill the screen, as the phone apps' zoom does, for a 4:3 video or one in another shape than the screen (NicholasBly discussion 193). Fill does not look for black bars: bars inside a 16:9 video stay, while bars inside a 4:3 video may be cropped along with the rest of the picture. Not on Shorts. On a webOS 26 TV a 4:3 video filled the width with Fill and had its bars with Fit. Older webOS versions are untested; there the picture may keep its bars.
+ **Previews on Playlist Rows** and **Previews Open the Video** (UI Tweaks, both off by default, as the app has worked so far). Asked for on a webOS 26 TV, where a playlist row's preview shows on the row and YouTube opened a preview left playing by itself (NicholasBly#220, #226). Previews on Playlist Rows keeps the preview on the rows of Watch Later and other playlists; on a webOS 25 TV it plays behind the page, heard but not seen, which is why it is off. Previews Open the Video lets YouTube open a preview left playing full screen after about 40 s. With Force Max Quality on, YouTube then usually loads the video again at that quality instead of carrying the preview on (the app clears the flag that makes it carry the preview on; it does not load the video itself): a preview carried on kept the preview's lower quality for about 30 s, as Force Max Quality leaves it alone so as not to load it again (NicholasBly#236). On a webOS 26 TV (2026-12-06): with Force Max Quality off, 2 of 2 previews were carried on and stayed at the preview's 1080p or 1440p for as long as watched (up to 34 s); with Max, 4 of 5 opened by loading the video again, a pause of 2 to 7 s, and played at 2160p 0 to 13 s later. With Open Playing Previews Without Reloading on, the preview is carried on as before. Either switch applies to what loads after the change: YouTube reuses a page it has already read, so the rows of one already shown may keep how they were until the app is restarted, while rows loaded later (more of a long playlist) follow the switch. A guest with Separate Settings for Each Account on loses the change at that restart (checked on a webOS 26 TV, 2026-12-06: a playlist opened again in the same session kept its row previews with the switch turned off; after a restart it had none).
+ **Thumbnail Size** (UI Tweaks > Browsing, 100% by default, from 90% down to 60%): smaller tiles, with their text, on Home, the other browse pages (a channel, Gaming...) and Search, so more of them fit in a row, for a large screen where three tiles and a bit of a fourth fill a row (NicholasBly discussion 220). Not on webOS 3, whose engine has no CSS variables. It reaches into YouTube's own row components; when a YouTube update renames what it uses, the rows stay as YouTube draws them. Each row keeps its first tile where YouTube puts it at 100%. Checked on webOS 26 (2026-12-09) on Home, Search, a channel page and Gaming. The rows reach the bottom of the screen also where the page starts at its top (a signed-in Home, the Library; webOS 26, 2026-12-11): there the rows below 85% of the screen were cut off at 80%, a dark band over the bottom row (discussion #302). Ported from stanbrown's NicholasBly/youtube-webos#218, without its Home row merging (the Home pages seen here are rows that scroll, which fill on their own) and its separate text size (text larger than its tile pushes the channel and the views out of YouTube's fixed-height tile).
+ **Keep the Focused Row's Size** (UI Tweaks > Browsing, off by default): on Home, YouTube draws the row you are on bigger than the others. With this on it keeps their size, so more of the next row shows.
+ **Scroll Long Titles** (UI Tweaks > Browsing, off by default): when a tile stays focused for 2 seconds and its title is cut to two lines, the title scrolls up inside its box, about 2 seconds a line, waits 2 seconds at the end and starts again. Only the focused tile's title moves; the channel and the views lines stay in place. Asked for in discussion #302.
+ **Subtitle Look** (Player): **Subtitle Text Colour** (White, Light Grey, Grey, Dark Grey, Yellow, Orange, Red, Light Red), **Subtitle Outline** (soft, sharp or bold), **Subtitle Background** (None, Black 50%, 75% or 100%) and **Subtitle Opacity** (100% down to 5%). The first three start on YouTube's Default; Opacity starts on 100%, which changes nothing, so YouTube's own opacity stays. The font and size still follow YouTube's own subtitle settings; a colour or background set here overrides YouTube's until it is set back to YouTube's Default. Checked on an LG C5; webOS 3-5 untested. From Matis94 (#274).

+ Tools: the daily [YouTube TV watch](.github/workflows/yt-tv-watch.yml) also checks every YouTube name the app's `src/` uses (`ytlr-`/`yt-` tags, `*Renderer`, `*ViewModel`, `*Command` and `*Endpoint` keys) that youtube.com/tv's public code had: one gone opens the issue with the files that use it. A new YouTube build alone is a line in the report. Names only the server's data holds (`videoRenderer`, `heatmapRenderer`...) are not in that code: a TV capture (`tools/yt-tv-snapshot.cjs build`) now keeps them, and `diff` lists the ones a new capture lacks.
## Changed

+ **Search results**: the video titles keep YouTube's own font, Roboto, as on Home and every other page, instead of the TV's LG Display the app gave them there (from NicholasBly 0.8.5, when YouTube used the TV's font elsewhere). LG Display set the ellipsis of a cut title in the middle of the line. Checked on a webOS 26 TV (2026-12-10): Home, a playlist, a channel and Music all use Roboto.
+ **Show Video Quality, Under Title**: the tag has a see-through dark grey background with white text and rounded corners, as the clock and the Stats for nerds panel, instead of a white outline, so it reads over a bright video too (NicholasBly discussion 220). With OLED-Care on it is a see-through light grey.
+ **Stats for nerds**: a see-through dark grey panel with rounded corners and room around the text, instead of a square near-black box with the text on its edges (NicholasBly discussion 220). Also when it is opened from YouTube's gear menu (Stats), where the panel sits outside the player and stayed a black box; that one moves slightly to the right so the room around the text does not push it against the screen edge. With OLED-Care on it stays black, with the same corners and room.
+ **Clock in UI** (and Show Watch Time With the Clock): a see-through dark grey box with white text, as the Stats for nerds panel, with a little more room at the sides, so it stays readable over a bright video too (NicholasBly discussion 220). With OLED-Care on it keeps the old box. The new setting **Clock Background** (Interface, Glass by default) brings back the old, almost clear box with Faint. Checked on webOS 26 on 2026-12-09. On a playlist page (Watch Later and Liked too) the clock sits top left, as it covered the titles of the first rows top right (NicholasBly discussion 220).
+ **OLED-Care Mode**: the channel page's backdrop and the fades of community post and Shorts tiles are black instead of grey, and a thumbnail's background is black while its picture loads. The channel's Videos, Shorts and Playlists tiles and the loading placeholders keep their grey. From Matis94 (#274).
+ **README**: voice search not working on webOS 26 is listed under Troubleshooting as a known issue.
+ **Less work for the TV** with a preview playing, with the remaining time shown and with a Manual Skip button. Fix Black Tile Previews looks up what covers a preview, which restyles the whole page twice (40-50 ms on a webOS 26 TV): on webOS 22 and newer only once the focus has stayed on a tile for 200 ms, and its timed re-check (every second on webOS 3-6, every 5 s on 22+) only when YouTube's page changed or the video moved since the last look, or at every 5th check. Show Remaining Time keeps its text in an attribute of the duration, shown by a fixed rule, instead of rewriting a stylesheet every second that restyled every element of YouTube's (the whole page on webOS 3); the text is there as soon as the controls show, not a second later. The Manual Skip button only moves when its place changed. The preview countdown on a tile writes its time into the tile's text instead of putting a new text in every second, which Fix Black Tile Previews counted as a change to the page: on a webOS 26 TV it was the only change on Home while a preview played, so while a preview plays on a page that holds still its re-check now looks up once every 25 s instead of every 5 s (on webOS 3-6, which re-checks every second: every 5 s instead of every second). In 10 s measured just after a preview started it looked up once instead of twice (2 style recalcs instead of 13). On an LG webOS 26 TV (2026-12-11): moving between playing previews took about half the style time (70 vs 141 ms over 8 presses) with no lookups, and the remaining time about a third (5 vs 18 ms over 4 s). webOS 3-6, where the timed re-check saves the most, is untested on a TV.

## Fixed

+ **Previews Open the Video with Force Max Quality on**: the preview's sound no longer fades out in the last seconds before the video opens (NicholasBly discussion 220). To load the video again at the best quality, the app takes YouTube's carry-on flag out of the preview, and without it YouTube fades the preview out over the 6 s before its end, which comes just after the open. The fade is now cut to its last moment, after the open. Checked on a webOS 26 TV (2026-12-10): the volume stayed put until the open, and the video played at 2160p.
+ **Settings panel stuck at its top**: on some starts the arrow keys and the wheel moved the highlight below the panel's edge while the page stayed put. YouTube puts every scrolled element back to its top; the app stops that for its own panel, but only when its guard is registered before YouTube's, which a normal start does (checked on webOS 26) and a fresh install's first start may not. YouTube's reset is now also dropped when it runs first. Not on webOS 3 (Chrome 38), where only the old guard holds. Not yet seen on a TV after a fresh install (NicholasBly discussion 220).
+ **Settings panel and the Magic Remote wheel**: the wheel scrolls the page smoothly, instead of the page jumping to a row now and then. YouTube turned each notch into an arrow key as well, which moved the highlight a row and scrolled the page to it (NicholasBly discussion 220). Checked on webOS 26 on 2026-12-09.
+ **Playlist rows: the now-playing equalizer moves again.** On the row of a playing playlist, the playing video showed three sharp bars that stood still. YouTube's TV client draws them as bars and its stylesheet has their movement, but no rule applies it, so they stood still (NicholasBly#226, discussion 220). The app now applies it, a 1 s cycle; a paused video's bars stay still, as YouTube marks them. Checked on a webOS 26 TV (2026-12-08). The three bars also end on one line now: YouTube's sizes fall between pixels on a 1080p screen, and the middle bar ended a pixel higher than the others (discussion #302); they are now whole pixels (checked on the webOS 26 TV, 2026-12-11).
+ **Fix Black Tile Previews** on a playlist page: with Previews on Playlist Rows on, the thumbnail of the second row below the focused one went blank while the preview played (NicholasBly discussion 220, webOS 26). Only what covers at least half of the playing video is cleared now: the page and the tile's own picture are, another row's thumbnail is not. Reproduced and checked on a webOS 26 TV (2026-12-10), where the playlist page's preview fills the whole screen; not yet on the reporter's TV.
+ **Previews Open the Video**, off (the default): a channel page no longer opens its header video full screen by itself. The focused Play button's preview opened it 8 s in, on main too: YouTube's button renderer gives its preview a fixed 8000 ms, so the response has no delay to stop. Off, the header buttons get no preview; pressed, they open the video as before. On, YouTube's behaviour stays. Seen on a webOS 26 TV in guest mode (YouTube's Previews with sound on); with it off the header plays no preview anyway.
+ **Remove Black Text Boxes: a playlist page's background is back.** On a TV that YouTube puts in memory saving mode, a playlist page has its first video's thumbnail as background. With Remove Black Text Boxes on, the page was black instead: taking YouTube's memory saving class off <body> also brought back the near-black layer YouTube draws over that background. That layer now stays off while the class is taken off; the rest stays as it was (NicholasBly discussion 220; checked on a webOS 26 TV that gets memory saving mode). The same for the playlist row whose preview plays behind the page: its thumbnail was a black box (YouTube's near-black now-playing overlay, which memory saving makes see-through), and now shows (discussion #302; checked on the webOS 26 TV, 2026-12-11). The same for the playing video's tile in the row under the player, which has its own overlay (discussion #302; checked on the webOS 26 TV, 2026-12-12).
+ **Force Max Quality, Max**: it now asks the player for the video's best level by its name (2160p, say), as Up to does, instead of YouTube's general "highest" level. On a webOS 26 OLED, Max stayed below the top quality while Up to 2160p reached it (NicholasBly discussion 220). The general level is still asked for while the player lists no levels yet.
+ **Playback Speed Control on webOS 4-6** (#97): a soft hiss with a light crackle under it, like an old vinyl record, was heard for the whole video at every speed but 1×. These TVs decode YouTube's AAC at 44.1 kHz, while the TV's sound runs at another rate (most likely 48 kHz). The speed's audio is played as pieces of about 0.1 s, and the browser converted each piece to that rate on its own, so every join between two pieces, ten a second, got a small step. The audio is now converted to the TV's rate in one stream before it is cut into pieces, and the pieces join sample for sample. Any TV whose sound runs at another rate than the video's audio gets the same fix. Reported by DreamcastGZ.
+ **webOS 26**: a TV upgraded to a newer webOS through LG's webOS Re:New (a 2023 or 2025 TV on webOS 26) is now taken as the webOS it runs, read from its firmware version (33.x webOS 25, 43.x webOS 26), not by the year it was made. An older TV upgraded to webOS 25 or 26 now gets the webOS 25+ fixes, such as Block webOS Cast Service. The README lists webOS 26, and the "permission denied" install error on webOS 26 (Device Manager 1.99.20 or newer fixes it).
+ **Show Remaining Time / End Time after going back to 1x**: it kept counting with the speed before (at 1.5x, 30 minutes left showed as 20 and the end time was early) until the next video. YouTube's player wrote the old speed on the video when it loaded again; the video itself played at 1x. Found on webOS 26.
+ **Playback speed: the Speed button opens the speed menu.** The app switches on the Speed button YouTube sends greyed out. When YouTube sent that button with a command of its own (one that only says the speed is not available), the button looked switched on, but pressing it showed that message instead of the speed menu. The button now always opens the speed menu; one that already opens it is left as it is. No one has reported it yet. Idea from vTodorov's fork (vTodorov/youtube-webos@50707a0).
+ **A video opened from LG's search on the Magic Remote** (webOS 26): the watch page got the id as `v=<id>`, so Return YouTube Dislike had nothing to show, and YouTube hid the microphone button next to search until the app was restarted. The id is now cleaned up for a YouTube address too, and such an address gets the app's voice flags; its own parameters stay. Seen on a webOS 26 TV (2026-12-01).
+ **Auto Login off ("Who's watching?" every time)**: a video opened from LG's search no longer brings the account picker back over the video, nor starts the video over after the pick. The account picked stays for that app session, up to an hour after the last page load or pick. When the app comes back from the background (Quick Start+ keeps it running while the TV is off, or another app came to the front), it asks who is watching again, on Home, as on a new start. Auto Login on is unchanged. Seen on a webOS 26 TV.

## [0.11.1] - 2026/11/29

Show Chapters, a chapter list for a remote key; Playback Speed 1.25x / 1.5x / 1.75x / 2x and Like Video actions; Show Original Titles on the Interface page, also without DeArrow; Force Max Quality's higher limit applies to the video playing. With Separate Settings for Each Account, guests start from the defaults and the panel waits for an account to be chosen. Fixes: words heard twice around a speed change, the OLED Black Overlay under SponsorBlock's segment list, What's New see-through over a playing preview, a bound key also reaching YouTube. Ships both packages: `_webOS22+.ipk` for webOS 22 and newer, and the legacy `.ipk` for webOS 3-6.

## Added

+ **Show Chapters**, a new action for a coloured button or a number key (Shortcuts tab): a list of the video's chapters over the player, with their start times and the one playing marked. Up and Down (or the Magic Remote's wheel) move, OK (or a click) jumps to the start of a chapter and closes the list, and Back (or the same key again) closes it. On a video with no chapters of its own, the community's chapters from SponsorBlock are listed, with Use Community Chapters on. YouTube's TV app has no chapter list of its own.
+ **Playback Speed 1.25x / 1.5x / 1.75x / 2x**, four new actions for a coloured button or a number key (Shortcuts tab): straight to that speed, and back to 1x when pressed again at it. Not on a live stream, as Toggle Speed. From DieegoAlves's fork.
+ **Like Video (on/off)**, a new action for a coloured button or a number key: presses the thumbs-up under the player, as OK on it would, and says "Liked" or "Like Removed". From DieegoAlves's fork.

## Changed

+ **Show Original Titles (Not Translated)**, formerly DeArrow's **Untranslated Titles**, is on the Interface page and works with DeArrow off too: video titles as their uploader wrote them, where YouTube shows them translated into the TV's language. With DeArrow off it asks only YouTube's own oEmbed (one request per video shown, on youtube.com), never DeArrow's server, and shows the title exactly as uploaded: no Title Case, no emoji removal, thumbnails and badges left alone. With DeArrow on nothing changes. The setting is the same one: if you had it on with DeArrow off, the titles on the tiles now show as uploaded after the update.
+ With **Ad Blocking** off, the rows that need it (Reduce Telemetry & Tracking, the Cosmetic Filtering switches and the Feed Filters section) say "(needs Ad Blocking)" beside their greyed-out label. A box ticked there looked switched on but did nothing; it stays ticked and works again once Ad Blocking is back on.
+ Player page: the description of **Subtitle Position** is under its own row again; it was under Subtitle Delay's.
+ **Fit Page Beside Open Menu** is no longer shown in the settings on webOS 3 and 4, where it could be switched on but did nothing: it needs a browser feature (ResizeObserver) those TVs do not have.
+ With **Separate Settings for Each Account** on, the settings panel no longer opens on the account selector: the previous account's settings are still loaded there, so a change made there went to that account, not to the one chosen next. A notice says to choose an account first; once one (or guest) is chosen the panel opens as before. With the option off nothing changes.
+ With **Separate Settings for Each Account** on, a guest session starts from the default settings, not from the shared ones: those are the settings of whichever account was in use when the option came on, so a guest got that account's theme, filters and SponsorBlock choices. The device settings (codec, auto login and the like) are still the TV's. A new account still starts from the shared settings.
+ **Fix Black Tile Previews** is always on while **OLED-Care Mode** is on: its true-black background (on the browse page) is drawn over the tile preview on every TV, so with the fix off a preview played its sound over a black tile (as NicholasBly/youtube-webos#231 reports; seen on a webOS 25 TV). The panel shows the box checked and greyed out while OLED-Care Mode is on; its own value is kept and comes back when OLED-Care Mode is turned off.

## Fixed

+ **OLED Black Overlay**: SponsorBlock's segment list (shown as a video with segments starts) was drawn over the black screen; the overlay is now above it and the Skip button, and only the notifications show over it. From garbsclassic's fork.
+ **Force Max Quality**: a higher limit set in the panel during a video applies to that video too: one higher than the limit the video was loaded with (its bigger formats were left out then) loads it again where it is, about 1.5 s, with its subtitles and speed. Above 1x, where the playback speed holds a video at 1080p, a lower limit (Up to 720p or 480p) holds instead.
+ **Fix Black Tile Previews**: What's New and the app's other windows opened over a tile whose preview was playing were see-through (the tiles showed through them). Only YouTube's own layers are cleared now.
+ **Shortcuts**: a key bound to an action is no longer also passed to YouTube's own key handler; keys with no binding, and a player action pressed on Home, still reach YouTube as before.
+ **Playback speed: words heard twice around a speed change.** A speed change waits 0.8 s for more presses, but the video went on from where it was at the key press, so the last 0.8 s (1.2 s at 1.5x) played again. It now goes on from where it is when it reloads. Also, after a reload above 1x a webOS 25 TV plays the picture slower than the speed for about 2 s; the sound got ahead of it and went back over what was heard (about 0.3 s, two or three times). It now waits for the picture (a short silence) instead.

## [0.11.0] - 2026/11/25

SponsorBlock grows: a Skip button for Manual Skip segments, Blue to take an auto skip back, community chapters on videos with none of their own, Ignore Segments Shorter Than, Never Skip on These Channels, and the time saved in its tab. A Queue row under the player; Force Max Quality as a choice with an upper limit (Up to 2160p … 480p), which starts at Off, as the old switch is not carried over; Skip AI-Upscaled Qualities; Subtitle Delay and Subtitle Position; Remember Playback Speed and a Toggle Speed action; DeArrow's Untranslated Titles; search filters for duration, type and features; Fix Black Tile Previews on webOS 22 and newer too. The settings are kept in a second place (IndexedDB), so they survive YouTube TV emptying localStorage. Guest Mode: Hide Sign-in Buttons is gone. Ships both packages: `_webOS22+.ipk` for webOS 22 and newer, and the legacy `.ipk` for webOS 3-6.

## Added

+ **Fix Black Tile Previews** on webOS 22 and newer too, on by default as on webOS 3-6 (UI Tweaks): for a TV that plays a tile preview's sound over a black tile. Previews show their picture on most of these TVs, but some do not (NicholasBly/youtube-webos#221: a webOS 26 C4 and others). The same clearing as on webOS 3-6 shows the picture there, as NicholasBly/youtube-webos#229 by valentinBoch, which ported #156 and was tested on such a TV, found. On a TV that shows the picture anyway it changes nothing visible (tested on a webOS 25 TV: the same focus ring, no flash, the same scroll time). Ported back from it: on these TVs the stack over the preview is looked up when it starts, when the focus moves or the layout changes (once per frame) and every 5 s, not every second, and a shadow is not cleared (the focused tile's ring can be one). From its later version (NicholasBly/youtube-webos 4f7d787), on every TV: the settings panel open over a playing preview keeps its background, a preview whose source is taken away gives the page its look back at once, and on webOS 22 and newer only a transition around the video looks the stack up again. On webOS 3-6 nothing changes: a lookup every second.
+ SponsorBlock: **a Skip button for Manual Skip segments**, bottom right of the player above its controls, where YouTube puts the Skip button of an ad, in place of the "Press Blue to skip" notification in the top right corner. It shows while playback is in the segment, also with the player's controls hidden, names the key that skips it (Blue, or the key Manual Skip / Jump to Highlight is set to) and can be clicked with the Magic Remote pointer, for remotes with no colour buttons. It follows the player: a player made smaller by a side panel keeps it in its own corner. Disable Notifications does not hide it. It never takes the remote's focus.
+ DeArrow: **Untranslated Titles** (UI Tweaks, off by default): titles as their uploader wrote them, where YouTube shows them translated into the TV's language. For each video DeArrow looks at, YouTube's own oEmbed answer (on youtube.com, no third party) gives the title as uploaded; a different one is shown instead of the translation, formatted as Title Formatting says. A crowdsourced title still comes first; with Crowdsourced Titles (and Thumbnails) off, DeArrow does only this. Needs DeArrow on. From YouTube Anti Translate.
+ **Subtitle Delay** (Player): the subtitles 0.25, 0.5, 1 or 2 s earlier or later than the video says, for a track out of step with the sound. Each line of a track is moved as the track loads, so it applies to the next one loaded (turn the subtitles off and on again). From MickLesk's fork.
+ DeArrow: **Casual Mode: Keep Titles Voted Fine** (UI Tweaks, off by default): a video keeps YouTube's own title where DeArrow's casual voters found it fine (funny, creative, clever, descriptive or other), instead of the crowdsourced one; a vote cast for an earlier title of the video does not count. The thumbnail is DeArrow's as before. As DeArrow's own Casual mode with its default settings; the votes come with the answer the app already asks for.
+ **Community chapters** (SponsorBlock tab, Use Community Chapters When a Video Has None, on by default): on a video with no chapters of its own, Skip to Next/Previous Chapter goes by the chapters SponsorBlock users made for it, and says the chapter's name ("Next Chapter: Intro"). They are asked for with the other segments (actionType `chapter`, which the requests left out, so none ever came); they are never skipped, muted, drawn on the bar or listed. A video with chapters of its own uses those, as before.
+ **A Queue row under the player**: while the queue (Add to queue in the long-press menu) has videos, the watch page shows them first under the player, next first, after a Clear queue tile. OK on one plays it now, and it leaves the queue; the rest play on after it. Also with Hide Recommended Videos Under the Player on. No setting: the row is there only while the queue has videos. From TizenTube.
+ **Audio-Only Mode Streams Audio Only** (Player, off by default): with it on, Toggle Audio-Only Mode also tells the player to play the sound alone, so the hidden picture is not downloaded or decoded, which saves data and work for music and podcasts. The video loads again where it is when the mode goes on and when it goes off (a paused one stays paused there, and plays from there when played); the next videos on the watch page play audio-only too, until the mode is turned off or the watch page is left. The TV player plays the sound alone only at 1×: at any other speed it would stop silently, so above or below 1× the whole video plays with the picture hidden, and back at 1× the sound alone again. From VacuumTube's Music Mode.
+ Search filters beside Search: Upload Date (Interface): **Search: Duration** (Any, Under 4 min, 4-20 min, Over 20 min), **Search: Type** (Any, Videos, Channels, Playlists, Movies) and **Search: Only** (Any, 4K, HDR, Live, Subtitles). They go out with each search as the filter YouTube's own search page sends, together with the upload date; a search that carries a filter of its own (a channel's search) is left alone. No sort: YouTube no longer honours its sort by upload date. From SmartTube's search options.
+ SponsorBlock: **Ignore Segments Shorter Than** (Off, 1, 2, 3, 5 or 10 s): a shorter segment is not skipped or muted, only shown on the seek bar. From SponsorBlock's own extension and iSponsorBlockTV.
+ SponsorBlock: **Never Skip on These Channels**, a list of channel names (compared without case), edited like Blocked Channels: nothing is skipped or muted on their videos, and the segments stay on the seek bar. While the player does not know a video's channel yet, nothing is skipped either; one still unknown after 10 s counts as not listed. Auto Skip to Start does not jump to the highlight on a listed channel either; Blue still does. Show time with skips removed takes nothing off there. A new shortcut action, **SponsorBlock: Never Skip on This Channel (on/off)**, puts the channel of the video playing on the list, or takes it off. From SponsorBlock's own extension and iSponsorBlockTV.
+ SponsorBlock: **Blue just after an auto skip takes it back**: within 8 s of it, the video goes back to where the skip started and the segments it jumped over play, also two back to back skipped in one jump, until playback is past them. Blue still skips a manual segment first; the highlight jump waits those 8 s. Not after a seek elsewhere, nor after a switch to another account (the skip counted in the first one's time saved stays there).
+ SponsorBlock: the **time saved** by skipping, and the number of skips, at the bottom of the SponsorBlock tab, with a Reset button. A skip taken back with Blue is not counted. Reset All Settings leaves it alone.
+ SponsorBlock: **Count My Skips on SponsorBlock** (off by default): each skipped segment is reported to sponsor.ajay.app as viewed, by its id only, as SponsorBlock's own extension does, for the view counts its submitters see. It is reported as it is skipped, so a skip taken back with Blue stays counted there (the API has no way to take a view back); only the time saved here leaves it out.
+ **Remember Playback Speed** (Player, off by default, under Playback Speed Control): the app starts at the speed last set, not at 1×, and the first video opens at it with no reload, as the next video after a speed change does. A live stream and the tile previews still play at 1×. With Separate Settings for Each Account, each account has its own: picking another in Who's watching switches to its remembered speed (1× where it has none, or has Remember Playback Speed off).
+ Shortcuts: a new action, **Toggle Speed (1x / Last)**: from 1× to the last other speed set (1.5× before any), and from any other speed back to 1×.
+ **Subtitle Position** (Player): Default, Higher or Highest. The higher ones lift the subtitles, for a TV or soundbar that covers the bottom of the picture, or text burnt into the video.
+ The settings are kept in a second place, the TV app's IndexedDB, as well as in localStorage, where they have always been. YouTube TV empties localStorage now and then, and every setting went back to its default with it. An app that starts with no settings in localStorage takes them from the copy (and one whose last run could not read the copy tries again, rather than taking that run's defaults for the settings), with each account's settings when Separate Settings for Each Account is on; they apply at once, and a setting read only as the app starts (Force Video Codec, say) from the next start. The settings an older version stored are copied a moment after the first start of this one. No setting. From Zucchiniii's fork.
+ **Skip AI-Upscaled Qualities** (Player, on by default): the qualities YouTube makes by upscaling a smaller video with AI ("Super resolution") are taken out of the video's list, so neither YouTube's adaptive stream nor Force Max Quality picks them; the real ones play. Each such format says so in its tags (`xtags`, the pair `sr=1`); a video that has only upscaled formats keeps them. From [VacuumTube](https://github.com/shy1132/VacuumTube).
+ **Force Max Quality** (Player) is a choice now: Off, Max (the best quality the video has, as the switch did), or Up to 2160p, 1440p, 1080p, 720p or 480p: the best quality up to that size, for a slower connection or a TV that struggles with 4K. The bigger formats are left out of the video's list, so YouTube's adaptive stream does not go above the limit either. A size counts as YouTube labels it: a landscape video by its 16:9 height (a 21:9 2560x1072 is 1440p), a vertical one by its short side (1080x1920 and 1080x2400 are 1080p). A video with nothing that small plays as before. A change in the panel applies at once, to the video playing too; a higher limit than the one the video was loaded with (its bigger formats were left out then) loads it again where it is, about 1.5 s, with its subtitles and speed (a paused video when it plays on). Above 1x, where the playback speed holds a video at 1080p, a lower limit (Up to 720p or 480p) holds instead, and back at 1x the video goes to the best quality up to the limit, not Max. The old switch is not carried over: Force Max Quality starts at Off.

## Removed

+ Guest Mode: Hide Sign-in Buttons. A guest's settings are not kept, so the switch had to be turned on again in every guest session, and it is off by default: YouTube's sign-in tiles and buttons show for a guest, as they did with it off.

## Fixes

+ Playback speed: a codec check that fails late, for a configuration the audio has already moved on from, no longer stops the speed (it fell back to 1x). Found by an outside audit.
+ Playback speed on webOS 6 and older: above 1x the video is played in VP9 or H.264 instead of AV1, when the video has one of those the TV can play. The speed makes the decoder show that many more frames a second: on an LG OLED C1 (webOS 6), AV1 1080p30 at 1.75x-2x dropped 7-15 frames a second and the picture stuttered, while VP9 of the same video dropped none. At 1x, on newer TVs, and with Force Video Codec set to AV1, nothing changes. From vviniciusbarreto/youtube-webos (7ce70e9), there for every speed and codec probe, here only for the player response of a video played off 1x.
+ Queue: the Queue row shows under the player on webOS 25 too. Its header was only in the older place, and the newer client draws a watch-page row only with its header where YouTube's own rows have it (headerRenderer), so the row was in the response and never shown. It has both now.
+ Toggle Subtitles switches on the track in the subtitle language set in Auto-Translate Subtitles (its own words, else speech recognition, else the auto-translated copy the app adds), picked as Subtitles When a Video Starts picks it; with none set, or no track in it, the track the player itself would choose, as its own captions button does: the viewer's last language, else the video's. It took the first track of the player's list, which is in alphabetical order, so a video with many translations got Afrikaans (seen on a webOS 25 TV with a TED talk); where the player cannot choose, the TV's language comes first now (its region first, pt-BR before pt-PT), then the video's default track, from the video's own tracks when the player has no list yet. Pointed out by bvb's fork (fork watch #210).
+ Most Replayed graph: a progress bar that YouTube positions after the graph was first drawn keeps its own position. The bar's position was read once per bar, so a redraw after it had been positioned still made it relative, which moves a positioned bar; it is read again at each redraw now. Found with a mutation test.
+ Queue: a video the viewer opens while the queued one is on its way is no longer replaced by it. The queue held its command back only once the chosen video was playing; one still loading when the command went out lost to the queued video. The watch page's address is checked when the command is sent now, and the queued video plays at the next end instead.
+ Most Replayed graph: a progress bar that YouTube positions with no change of its size keeps its own position too. The graph's rule was written again only when the bar's place or size changed; a change of the bar's class or of its inline position rewrites it now.
+ Watch Later and the other playlist pages no longer play a preview nobody sees. YouTube sends a preview for each row of a playlist page too, but the TV app does not put the player on the row there: it played full screen behind the page while the row's time counted down, heard with Video Previews set to With sound. The rows' preview is dropped, so focusing a row plays nothing; OK opens the video as before, and Home, search and Subscriptions keep their previews. Seen on a webOS 25 TV in 0.10.0; NicholasBly/youtube-webos#227 reports previews that are "just playing audio".
+ An error in the app's handler of the player's state changes, or in one of its own commands (the queue, the long-press menu entries), no longer reaches YouTube's player or its command handling, where it could stop YouTube's own listeners for that change; a command whose handler fails goes on to YouTube as it would without the app. As TizenTube does.
+ The subtitle style chosen in YouTube's own settings (font, size, colours, background) is kept. YouTube TV keeps it in a record with an expiry date (TizenTube's users saw it go after about a month), and it was lost with localStorage when that was emptied; then the subtitles went back to white on black. The record is moved a year on before it runs out, and the style is kept with the app's settings too, from which a record that is gone is written back. No setting. From TizenTube (reisxd/TizenTube#608).
+ SponsorBlock: on a video with chapters, the segment marks on the progress bar follow the chapters. YouTube draws such a bar as one piece per chapter with a gap after each (6 px on a webOS 25 TV), so a mark placed by time alone could reach into a gap; a segment across a gap is now one mark per chapter, and the marks are drawn again when the chapter pieces appear after them. From garbsclassic's fork (fork watch #208).
+ Comments panel fix: only what YouTube's closing rule collapses is undone, and only for the closing-class selectors of its rule. The fix used to set the width, height and max height of everything in the rule's selector list as well, which beat the panel's own inline width and could keep an unrelated class of a merged rule laid out. From garbsclassic's fork (fork watch #208).
+ Shortcuts: YouTube TV sends each colour key the app dispatches back a moment later, unmarked (the Shorts keep-alive's Yellow comes back as keycode 170 within 1-24 ms, measured on a webOS 25 TV). On webOS 22 and newer that echo is marked untrusted and was already ignored, so nothing changes there. On webOS 3 (Chrome 38, which has no isTrusted) it could not be told from a press, so a binding on Yellow could run every 30 s while Shorts played; this was not seen or measured on such a TV. An unmarked key of the same colour within 100 ms of one the app sent is ignored now. From garbsclassic's fork (fork watch #208).
+ Tools: `tools/yt-tv-snapshot.cjs build` keeps the bundle that names the most of the preview anchors when a TV capture holds several (the TV loads youtube.com/tv's code in four, saved as `b0-main.js`...`b3-main.js`). It took the first one, which names none of them, so a capture made on 2026-11-22 showed `blockAdoption`, `autotransitionDelayMs` and the rest as gone though YouTube's code had not changed.
+ Settings panel: the SponsorBlock tab's time saved is the size of the rows' text (it took the panel's base size, about twice as large), with its Reset button beside it; in the SponsorBlock block the switches line up with the rows, hints and list below them; the channel and title lists (Filters, SponsorBlock) line up with the rows, and their "None." text is the size of the hints.

## [0.10.0] - 2026/11/19

Tile previews back on most newer TVs (webOS 22 to 25), now with a countdown, kept out of the watch history and no longer opening the video by themselves; four new actions and options (Repeat Video, Open Long-Press Menu, Open Playing Previews Without Reloading, Open Comments at the End of a Video); DeArrow's Title Formatting on webOS 3-6; settings that worked on the same thing merged into one row each (Video Previews, Show Video Quality, AI Videos, Max Thumbnail Quality, Subtitles When a Video Starts), which start at their defaults, as the old settings are not carried over; and Playback Speed Control fixes for webOS 4-6 (#97), with 0.5× and 0.75× playing through on every TV that has the speed (webOS 4 and newer). Ships both packages: `_webOS22+.ipk` for webOS 22 and newer, and the legacy `.ipk` for webOS 3-6.

## Added

+ Shortcuts: a new action, **Repeat Video (on/off)**: the video playing now starts again from its beginning at its end, instead of going on to the next video or YouTube's end screen. Pressed again it is off, and it ends with that video: another video, or leaving the watch page, turns it off. Not on live streams, which have no end, or on videos of 1.2 s or less. A seek into the video's last 1.2 s while it plays starts it again too, or into its last quarter for a video shorter than 4.8 s (the last 0.75 s of a 3 s one): YouTube goes on to the next video from there.
+ **DeArrow: Title Formatting on webOS 3 to 6**: Title Case and Remove Emojis and Fancy Text work on the old TVs too (UI Tweaks, DeArrow). The webOS 22+ package's formatter cannot run before webOS 5 and was left out of the other package for its size; that one now has a smaller port of it, from [Bolli YouTube](https://github.com/aktiwers/bolli-youtube), which gives the same Title Case. The other formats stay on webOS 22+. With DeArrow on, an English TV gets Title Case by default there now, as on webOS 22+.
+ The video titles on the search page use the TV's own font, LG Display, like every other page, instead of the Roboto that YouTube TV's CSS gives them there. No setting: off an LG TV the font is missing and Roboto stays. From NicholasBly 0.8.5.
+ Tile previews count down: while a preview plays, the time on its tile shows what is left of the video, as on YouTube's web pages; YouTube TV left it at the full length. The tile's own time comes back when the preview stops, the focus moves on or the video opens. A live badge stays as it is. Also on the search results, whose tiles are of YouTube's newer kind (`yt-lockup-view-model`) on webOS 25: they had no countdown.
+ Shortcuts: a new action, **Open Long-Press Menu**, opens the focused video's long-press menu as a held OK would, with "Add to queue" when More Options in the Long-Press Menu is on. Phone remote apps that use LG's network remote API can only send whole key presses, so they could not open this menu. It is on no key by default. Requested in #143.
+ **Open Playing Previews Without Reloading** (UI Tweaks, off by default, experimental): OK on a tile whose preview is already playing carries that playback on, full screen, instead of stopping it and loading the video again. YouTube hands a playing preview over to the watch page this way by itself after a few seconds; for OK the server forbids it on TVs with a flag on the preview's data (`blockAdoption`), which is cleared in the response, and YouTube's player resize animation is switched on, so the preview grows into the watch page. With Force Max Quality on, that setting no longer forces the top quality on a preview carried over this way (which loaded it again and undid the hand-over): YouTube raises its quality by itself, without a reload, about 25 s in. On a webOS 25 TV OK handed the preview over in 8 of 8 tries, with Force Max Quality on and off. Should YouTube rename the flag, the switch does nothing and videos open as they do today. From Zucchiniii's fork (fork watch #139), where it was measured on an LG C5.
+ **Open Comments at the End of a Video** (Player, off by default): when a video ends on the watch page, the comments panel opens, as Toggle Comments would open it. Only with YouTube's Autoplay off: with autoplay on, the panel would stop the countdown to the next video for good. Not on Shorts, not with a side panel already open, not on a video without comments, and not when a key was pressed in the last 3 s; once per video, so a closed panel stays closed on the end screen. Requested in #160.

## Changed

+ **Video Previews** (UI Tweaks) takes the place of Previews With Sound and Mute Video Previews, which worked on the same previews: Default leaves them to YouTube's own setting, Off turns them off, Without sound turns them on muted and With sound turns them on with sound. A change applies at once, with no restart: YouTube reads its setting as each preview starts. The two old settings are not carried over: Video Previews starts at Default. Nor are settings that older versions stored under other names (the clock switch, the remaining-time switch, DeArrow's one thumbnail switch): the app reads only the settings it has now.
+ **Show Video Quality** (Player) takes the place of Show Video Quality on Start and Show Video Quality Next to the Title: Off, At Start (the notice when a video starts), Under Title (the tag after the channel, views and date line under the title) or Both. The two old switches are not carried over: it starts at Off.
+ The Fix Multiline Titles switch is gone from UI Tweaks: the tighter lines it gives titles over more than one line, in the black boxes YouTube draws behind the player's titles when it saves memory, are always on. It was on by default, and with Remove Black Text Boxes on (the default) there are no such boxes to change. A stored value does not count.
+ The Load Rows Ahead switch is gone from Interface: the next rows are always asked for four rows before the end of the home screen, a browse tab or search, as they were by default. It only asks for the same rows sooner, so switching it off gained nothing.
+ **AI Videos** (Filters) takes the place of Remove AI Videos and Mark AI Videos, which could not both be on: Show, Mark (the "AI" badge, without Ad Blocking too) or Remove (needs Ad Blocking, which the setting then shows). It starts at Show; the two old settings are not carried over.
+ **Max Thumbnail Quality** (Interface) is one row with Thumbnail Strategy's choices in it: Off, Original, Fast or Smooth (SD). It starts at Off; the old switch and strategy are not carried over.
+ **Subtitles When a Video Starts** (Player) takes the place of Turn On Translated Subtitles Automatically and Don't Turn On Subtitles by Themselves: YouTube's Choice, Off (no subtitles until you turn them on) or Translated (only the Auto-Translate Subtitles language: YouTube's own subtitles do not show first). It starts at YouTube's Choice; the two old settings are not carried over.
+ Settings that only act while another is on are greyed out while it is off, as the clock's are: **Auto Login** under Bypass Nag Screens, and **Video shelf opacity** (UI Tweaks) under OLED-Care Mode, which its rule belongs to.
+ The Red button's OLED black overlay says "OLED Black Overlay On" and "... Off", the name of its action, instead of "OLED Mode Activated", which read like OLED-Care Mode.
+ The Emoji + Characters Fix switch is gone from UI Tweaks on webOS 3-4: the fix is on, as it was by default, and switching it off gained nothing. A TV where it had been switched off keeps it off until Reset All Settings.

## Fixes

+ Subtitles When a Video Starts: Translated: the subtitles are on from the first line, and no longer show for a second, go off and come back at the start of a video. They were turned on once the video played, and YouTube TV sets its own start-up subtitles a second after that (off, unless YouTube wants them), which turned them off again. The opened video now comes with the chosen language as its default track, turned on, so the player puts it on as the video loads and YouTube TV keeps it; a tile preview or the video loading behind "Who's watching" starts without subtitles. Where that cannot be done, they are turned on after YouTube TV's decision. YouTube's own subtitles, when the player remembers them being on, go at once with Off and Translated, and with Off they stay off after YouTube TV's decision too, unless you press a key.
+ **New Liquid Glass UI** reaches the player's left buttons (channel, description, subscribe) and the previous and next buttons too, as it did the buttons on the right: they stayed in YouTube's own look, solid grey where YouTube saves memory and faintly white with Remove Black Text Boxes on, so the two sides of the row did not match. A focused button keeps its white highlight. Measured on a webOS 25 TV in memory saving, with all four settings of the two switches (#158).
+ Auto Login: "Who's watching?" is answered before YouTube shows it, in the first seconds after a start or a relaunch, instead of being hidden and passed with a key press half a second later. Nothing flashes and nothing depends on timing; the key press stays for a selector that comes up all the same. As Bolli YouTube does it.
+ Tile previews play again on TVs that had none since 0.7.7 (#144, an LG C5 on webOS 25). The app tells YouTube it runs on an `O18` chipset again, as it did up to 0.7.6 and as webosbrew/youtube-webos still does: 0.7.7 took the LG Content Store app's user agent, which sends the TV's own chipset, and youtube.com/tv turns previews on (`inline_playback`) only for `O18`, `LM18A`, `M16P` and `M16PP`, whatever the webOS version. Of the 37 chipsets measured, the other 33 got none, among them `K24N` (a QNED92 on webOS 25), `O24N`, `O22`, `O20`, `K8HPP` and `M23`; TVs with one of the four kept their previews. So on most newer TVs, webOS 22 to 25 among them, the Home page plays previews again, with sound where Previews With Sound is on. The Previews With Sound note no longer says webOS 25 shows none. `bench/appinfo-test.cjs` fails the CI run if the packaged user agent loses `O18` again.
+ Tile previews no longer open the video by themselves. YouTube opened a preview left alone on a tile full screen after 39 s, with sound, and on a signed-in account it went into the watch history. Its timer (`autotransitionDelayMs`) is now turned off in every preview the app receives, with no setting: the preview fades out and stops after 40 s, as YouTube's previews without that timer do, and OK opens the video as before.
+ Tile previews stay out of the watch history. A preview left playing on a tile for about 10 s was taken into the watch history as a watched video, or moved an entry already there to the top; so did the preview that starts on the first tile each time the app opens. YouTube counts a preview with the same two requests as a watched video, and the app let both through. The preview's are dropped now, on Home, in search and on Subscriptions. A video that is opened is counted as before, also a preview opened with OK, and its place to resume from is kept. With **Open Playing Previews Without Reloading** on, OK carries the preview on as the same playback: its start request is kept for a while (80 s, the last three previews) and sent once just before that playback's first request that goes out, so the video goes into the history and resumes where it was left; the time spent in the preview is not counted. A preview nobody opens never sends it. No setting.
+ **Mute Video Previews**: a muted preview could still be heard for a moment as it started, and through its fade-out at the end. YouTube writes its own unmuted state back with every volume change; the preview is now muted again on each one.
+ **Playback Speed Control**: a speed set on a video no longer carries over to the tile previews on Home, which played at that speed with the speed's own audio. A preview plays at 1×; the speed stays set for the next video opened, and a preview that YouTube carries on into the watch page is loaded again at the speed once it plays there.
+ **Playback Speed Control on webOS 4-6** (#97): the sound cut out for about a second every second or two off 1×, while the picture played on. These TVs move the video's position (`currentTime`) in steps of 0.2-0.5 s instead of every frame, and the speed's audio took each step for a stall and the jump after it for a seek, so it stopped and started again. The position is now carried on by the audio clock between those steps, and a stall counts only when the position stays longer than the TV's usual step (still 0.2 s where it moves every frame). The same clock steps come on every TV when slowed down: on webOS 25, 0.5× was silent half the time and 0.75× about a sixth, and both now play through. Found with a diagnostic build on a webOS 4 TV, thanks to John-nata.
+ **Playback Speed Control on webOS 5** (#97): a speed from the menu went back to Normal about a second after the video started. This TV's YouTube appends the video in pieces, some starting in the middle of a WebM cluster, and their bytes can read as a number too big for JavaScript. The parser threw on it, and the speed took that for an error and fell back to 1×. Such a number is now unreadable data, like a cut element, and the piece is appended as media. The same for an MP4 box size beyond any number. Found by DreamcastGZ with the diagnostic builds.
+ **Playback Speed Control on webOS 4-6 and 22** (#97): fewer clicks in the sound off 1×. The engine keeps 1 s of audio queued instead of 0.4 s on these TVs, so a main thread busy for a moment (about every 5 s on a webOS 5 TV) no longer runs it dry. A/V sync is unchanged; small drift corrections are heard a little later. On DreamcastGZ's webOS 5 TV the queue no longer ran out in a whole session at 1.25× and 1.5×, where it had run out 23 times before.
+ Playback speed: preserve the subtitle track and the quality selected in YouTube's menu across a speed-change reload. Subtitle restoration belongs to that video only and stops after viewer input, including input while buffering. A newer manual quality choice during buffering takes precedence over the old cap. A quality below 1080p stays selected above 1×; returning to 1× keeps the selection across Force Max Quality's state and resize handlers. Explicitly enabling Force Max Quality releases that override. Denied storage access no longer interrupts the reload or loses a remembered quality. A failed subtitle restoration warns once after the final attempt, not on every retry.
+ DeArrow: settings and account changes are combined into one refresh. Visible tiles are processed first, including their queued thumbnail downloads; a thumbnail already waiting in the background moves ahead when its video appears. Running downloads finish without being restarted. Other videos are updated when their tiles appear, and thumbnail fallbacks can appear while a slow branding request is still pending. Max Thumbnail Quality no longer covers those fallback frames with an original thumbnail when a delayed probe finishes.
+ The settings load as defaults when the TV's storage refuses to be read (SecurityError); the whole add-on stopped at its start.
+ The long-press menu and the queue find the TV app's command resolver also when another entry in the app's registry has no instance yet (null); the search stopped there.
+ The long-press menu, the queue and the other features that use the TV app's command resolver share one lookup at the start, and a lookup that failed is tried again by the next action instead of never.
+ The long-press menu has the app's entries (Add to queue, Block channel) on a channel's videos that a search shows together in one row (a cluster on webOS 25); that row kept YouTube's own menu. Home and the other search rows had them already.
+ Closing the settings panel puts the focus back where it was when the panel opened, on the tile or button, instead of leaving it nowhere on the page. If YouTube replaced that element meanwhile, the focus is left to YouTube.
+ Seek presses still waiting to be applied (several presses add up first) and the forced controls of a chapter skip are dropped when the video, the address or the page changes: they no longer land on the next video. YouTube keeps the same `<video>` for the next video, so the address, the source and the player's video id are checked together.
+ Video queue: **Play Next in Queue** pressed again while the next video is still being opened says "On its way" with its title instead of starting another. A video the viewer picks meanwhile is kept, and the queued one goes back to the front of the queue.
+ Most Replayed and Time Remaining stop checking the page while the app is in the background, and look again when it comes back.
+ A setting changed just before the TV puts the app in the background is saved then. Settings are written a moment after a change, and a TV can suspend an app in the background before that moment.
+ The queue and the other features that follow the player's state keep following it when YouTube builds the player again on the same video, and Back pressed right after a video opens leaves no player attached behind it.
+ Fit Page Beside Menu stops measuring a menu YouTube has removed; it measured it every 2 s until another one came.
+ webOS 3-4: `Promise.prototype.finally` with no function given passes the result on, as on newer TVs; the add-on's own version of it failed instead.
+ Watch time: coming back from the background to a video that is buffering no longer counts the wait; it counts from when the video plays again.
+ Most Replayed graph: when YouTube puts a new progress bar of the same size in place of the old one, its own positioning is kept; the old bar's position:relative stayed on it.
+ Skip to Next/Previous Chapter lands on the chapter's own start. It worked the start out from the widths on the progress bar, which are whole pixels (a few seconds off), and on a long video with many chapters the bar draws only some of them, which put the skip minutes off (NicholasBly/youtube-webos#225, point 3).
+ DeArrow on the search results: a result drawn before DeArrow's answer came now gets its title and thumbnail on screen, as tiles elsewhere do; it kept YouTube's until it was drawn again. Search results are YouTube's newer kind of tile (`yt-lockup-view-model`) on webOS 25, which the on-screen pass did not look at.
+ DeArrow, Without a Crowdsourced Thumbnail set to Start, Middle or End (or the Random Frame's stand-in): on the search results and the newer Home rows the frame was squashed, with black bars above and below. YouTube's frames are 4:3 with the picture between bars and those tiles stretch their image to 16:9; it is now cropped to the picture.
+ Hide Left Menu Entries lists the entries under English names (Search, Subscriptions, Gaming...) whatever the TV's language, like the rest of the panel; they showed YouTube's own titles in the menu's language. Hiding still goes by the entry, so nothing stored changes.
+ **Playback Speed Control**, above 1×: a next video that YouTube starts low (a 60 fps one at 480p30 on webOS 25) is raised to the speed's cap (1080p, or the viewer's lower pick) once it has played 2 s. Only once per playback, so a slow line no longer has it loaded again at every pause or seek, and the raise no longer starts the video over: the picture stops for a moment instead. After a speed reload, a video that fell below a lower pick (720p) is raised to it too, and a seek made right at the start of a next video is no longer moved back.
+ SponsorBlock: no highlight jump and no "Jumped to Highlight" on a video YouTube cannot play ("This video isn't available"), with Auto Skip to Start or with Blue. A playable video that loads after its segments came is jumped once it loads, as before.

## Docs

+ README: the app's name and "LG webOS TVs" in the first lines, three more highlights (Playback speed, A video queue, Updates on the TV), a note on getting the Homebrew Channel (rooting or the Developer Mode app), and Open Comments at the End of a Video in the Player tab, where it was missing.
+ README: the SponsorBlock tab lists Intermission/Intro and Endcards/Credits under the names the panel shows, and the fork trail picture's description names no version.
+ README screenshots: the settings panel's title and the About tab no longer show a version (0.9.1 on the themes picture, 0.9.2 on the tabs), so they do not go stale with each release.
## Tests

+ The bench tests run on one shared harness (`bench/harness.cjs`: `createReporter`, `bootPage`, `trustedKey`), which boots the bundle on a page, collects its errors and reports each check; the tests that each had their own copy of that code use it now.
+ The coverage floor is 93.5% of lines, 92% of functions and 82% of branches; a CI run below it fails.
+ The subtitle tests that waited on the track list run on the test's own clock, so they no longer depend on the machine's speed.

## Build

+ A full release writes its version back to `main`: `package.json`, `package-lock.json` and `assets/appinfo.json`, so a local build shows the latest release rather than 0.9.0, and the version flags of the README's fork trail picture, which were updated by hand. [Update Homebrew Repository](.github/workflows/build_repo.yml) does it with `tools/release-bump.cjs`, in the commit that updates `repo.json`. A release older than what `main` has, a fix on an older line, moves nothing back. Tested in `bench/release-bump-test.cjs`.
+ That step cannot stop the Homebrew update: if `release-bump` fails (a tag like `v1.0.0-beta`, a fork trail without three flags), the run shows a warning, undoes what it wrote, and still commits `repo.json`. Before, the failure ended the step before the commit, so Homebrew Channel would not have offered the release.
+ CI: the job summary of every Build & Test run failed to upload ("supports content up to a size of 1024k, got 1271k"), twice a run. `tools/fork-watch-test.py` runs the fork watch on 400 test forks, and its ~1.3 MB report went into the real job summary. The test now writes it to a file of its own, and checks that the whole report is there, past where the issue is cut.
+ Line endings: `build-local.cmd` and `build-local modern.cmd` are stored with LF like every other file, and still checked out with CRLF. They were stored with CRLF, so a fresh checkout showed both as modified. The files on disk are byte for byte the same.
+ Tools: `tools/yt-tv-snapshot.cjs` takes a snapshot of what youtube.com/tv sends for previews (its code and the preview data on Home), and names what changed against the stored one (`bench/fixtures/yt-tv-snapshot.json`). [YouTube TV watch](.github/workflows/yt-tv-watch.yml) runs every day on youtube.com/tv's public code and opens an issue when an anchor the app depends on changes.
+ Fork watch: a fork whose branch shares no history with this repository is read by its own commits.
+ CI runs `npm run typecheck` (`tsc --noEmit`) and `bench/lifecycle-audit-test.cjs`.

## [0.9.2] - 2026/11/11

Playback speed on webOS 4-6 and 22, a play queue, new filters (Hide Videos Older Than, Hide Repeated Videos, Remove Mixes), Hide Left Menu Entries, Remove Black Text Boxes, Keep App Open When Paused and Reset All Settings, and the fixes from a review of the whole source: the first video after a minute on Home, previews taken for videos, Start Page on a launch or a cast, SponsorBlock's mute segments, Force Max Quality after a seek, and live streams at 1x. Ships both packages: `_webOS22+.ipk` for webOS 22 and newer, and the legacy `.ipk` for webOS 3-6.

## Added

+ **Playback Speed Control on webOS 4-6 and 22** (#97): these TVs have no WebCodecs, so the audio is decoded with the older Web Audio decodeAudioData() instead, about a second at a time, each piece with 4 AAC frames before and after it so the pieces join without a click. It works with **AAC audio only** (Chromium 53 cannot decode Opus that way): off 1× the player is offered AAC only, and a video without AAC stays at 1×. Not on webOS 3 (Chromium 38). Measured first on a webOS 4 TV with a test app, thanks to John-nata.

+ **Hide Left Menu Entries** (UI Tweaks): a switch for each fixed entry of YouTube's left menu (Search, Subscriptions, Music, Gaming, News...), listed once YouTube has loaded the menu; a ticked one is taken out from the next start of the app, and a section left empty with it. Home and the subscribed channels stay. Works with Ad Blocking off too. From MickLesk's fork.

+ **Hide Videos Older Than** and **Hide Repeated Videos** (Filters, Feed Filters, off by default, with Ad Blocking). The first hides videos older than a week, a month, 3 or 6 months, a year or 2 years, read from the "2 years ago" on the tile (never from its title or its channel). On webOS 6 and newer that works in any language YouTube is set to, with the wording the browser itself gives that language (as the TV app words it, e.g. "2 évvel ezelőtt" in Hungarian); on webOS 3-5 in English, Hungarian, German, Spanish, French, Italian, Portuguese, Dutch, Polish, Russian, Ukrainian, Turkish, Chinese, Japanese and Korean. A video shown as just as old as the setting goes too ("1 year ago" at a year), since YouTube shows "1 year ago" until it is 2 years old. A video whose date cannot be read, or has none, stays. The second keeps a video only the first time it shows on a page, when Home lists it in several rows. Both leave the history, the library, playlists and search as they are. Ideas from MickLesk's fork (fork watch #107).

+ **Remove Mixes** (Filters, off by default, with Ad Blocking): YouTube's generated Mix playlists leave Home, search and the rows beside the player: tiles and lockups of the Mix type, and playlists whose id is a Mix's (RD...). YouTube Music's albums and charts (RDCLAK...) and ordinary playlists stay, and so does a video that plays inside a Mix. Idea from MickLesk's fork (fork watch #107).

+ **Remove Black Text Boxes** (UI Tweaks, on by default): the player's title, channel line and timestamps get their soft shadow back instead of solid black boxes. YouTube's server can send a TV a memory-saving flag, at any time and still after a reinstall; YouTube then puts `app-quality-root` on the page, and its own stylesheet draws the boxes. The class now comes off, again each time YouTube puts it back; the rest of YouTube's memory saving stays as it is. Turned off, the class goes back. OLED-Care's true black under the player and the transparent shelf no longer need the class. From NicholasBly/youtube-webos#215, seen on an LG C2 (webOS 22).

+ **Reset All Settings** (About tab): a second press within a few seconds puts every setting back to its default. With Separate Settings for Each Account on, it resets this account's settings and the ones the whole TV shares; the other accounts keep theirs.
+ **Video queue**: with More Options in the Long-Press Menu on, holding OK on a video offers "Add to queue". Queued videos play one after another when the current one ends, and the queue lasts until the app closes. A video YouTube refuses to play is reported and the next one starts. The shortcut actions Play Next in Queue and Clear Queue can go on any key.
+ **Keep App Open When Paused** (Interface, off by default): YouTube closes the app 20 minutes (2 hours with no display) after a video was paused or ended, which shows as the app being gone when the TV's screensaver ends. With this on, that timer does nothing when it fires, also when the switch was turned on during the pause; the TV's own power settings still turn the TV off.

## Changed

+ The AI label and Most Replayed lookups ask YouTube as its web client, of a version written in one place now (`src/web-client.js`). Should YouTube stop taking that version, which it answers with an error to every lookup, a toast says so once instead of the two features going quiet.
+ Remove AI Videos / Mark AI Videos: a video YouTube answered "no AI label" for is remembered for a week and not asked about again. It was asked about again at every start of the app (the answer was kept for an hour, in memory), and Home shows much the same videos each time. A video that gets its label later is noticed when the week is over. And no video is asked about while the arrow keys move, the ones already waiting included: the lookups start once the remote is quiet.
+ DeArrow, Without a Crowdsourced Thumbnail: the note under it now says what Random Frame sends. For it the id of every video shown goes to DeArrow's servers; with the other choices only of the videos that have a crowdsourced thumbnail. Nothing about what is sent changed.

## Fixes

+ Playback speed on webOS 4-6: an append that YouTube made while the memory cap was removing played video waited for it only from the second video on. The first video after the app started went without that wait (the speed hook kept the SourceBuffer's append method from before the cap patched it), and when the speed's stand-in audio SourceBuffer was the first one made, no real one ever got it. Without it such an append fails, and playback can stall. And when the wait ended, YouTube's own next append could come first: the one held back was then appended while the SourceBuffer was busy, failed, and its piece of video was lost. It now waits for that append too and goes in after it (from #129). Also, a SourceBuffer lacking one of the time properties the speed converts no longer makes addSourceBuffer throw (no video at all); the TVs seen so far all have them.
+ Playback speed: the audio stretch hands out each sample as soon as it is final, about 23 ms sooner than before, so there is a little more audio queued ahead after each start or seek. What it plays is the same.
+ Language setting: an empty entry among the settings YouTube sends no longer stops the language change.
+ The first video opened after the app had been on Home for more than a minute with no player yet got no player at all: the attach made at the start gave up and was not made again for that video, so it had no Force Max Quality, no quality toast, no queue, and none of what follows the player's state. It is made again when the video opens. (On a TV where the script runs once the page has loaded.)
+ Show Video Quality on Start and Turn On Translated Subtitles Automatically: until the first video was left, a tile preview playing on Home counted as the video. It got the "Playing in ..." toast on Home and had its subtitles turned on, and the video then opened got neither, its one try used up. Both now wait for the watch page; a video opened from its preview gets them there.
+ Turn On Translated Subtitles Automatically: the one try is per viewing, not per session. A video opened a second time (after another video, or after going back to Home) got no subtitles, and with Don't Turn On Subtitles by Themselves on none from YouTube either. Subtitles turned off by hand still stay off while that video is watched; opened again, it gets them again.
+ Start Page: a launch into a video, a voice search or a cast is told from the address as the app builds it, with the query before the hash. It was looked for in the hash only, so it was told from the launch parameters alone.
+ SponsorBlock: a segment that mutes is no longer drawn on the seek bar or listed in the SponsorBlock tab while Allow segments that mute audio is off, where it is neither muted nor skipped (it looked like a segment that would be skipped). Turned on during a video, it shows at once.
+ Video queue: Play Next in Queue works from any page, not only while a video plays, so a queue filled on Home can be started there.
+ DeArrow switched off (or its copies dropped): a tile gets back YouTube's thumbnail as the response has it now. It got the address read when the video was first seen, which with Max Thumbnail Quality in Fast or Smooth (SD) could be a size the video does not have (a grey picture). Where YouTube's own response showed a bigger size (hq720), that one comes back.
+ Separate Settings for Each Account: an account seen for the first time on a TV whose shared settings are from before DeArrow's thumbnail fallbacks keeps the thumbnail switch those had, as the shared settings do.
+ Notifications: a message that stays until it is taken away ("Press Blue to skip") no longer gets a time limit when the same text is shown again with one.
+ SponsorBlock: "Muted ... segment" is not shown a second time when a setting changes inside a muted segment.
+ Left/Right Seek Step: a key release that never came (the panel opened meanwhile) no longer makes the next release of that key go missing for YouTube. The same for OK in the Update window when it was then closed with the pointer.
+ Playback Speed Control: the stand-in audio buffer is no longer "updating" when its `update` event fires, as a real one is not.
+ Hide Videos Older Than and Hide Repeated Videos: under a video played from a playlist, only the playlist's row is left whole, found by the playlist the response names for the playing video as well. A playlist named only there had its row filtered, and the recommendation rows beside a playlist were not filtered at all. A recommendation of a video in that playlist now counts as the repeat.
+ Prefer Original Audio: a format of the original track stays even when only its other formats say it is the original. It was dropped, which could leave a video without its AAC audio.
+ Remove Shorts / Remove Live Videos: the guide entries are found even when an empty (null) field of the same name comes first in the response. The search used to stop early, or take the empty field for the list.
+ Video queue: a queued video that played was not seen as playing, as the player's state event named no video (or the previous one), so a refusal YouTube sent later on that page (for the next video, say) skipped it with "Could not play". The event now names the video the player has.
+ SponsorBlock: after the segments were refreshed mid-video, a segment chosen with Skip to Previous could be skipped again, and another one left alone in its place; the choice now follows its segment.
+ Force Max Quality: switched off and on again within 2 s, its quality record is written again at once.
+ Force Max Quality: a video that fell below its best level on its own is put back up, once per video (a try that failed gets one more). One that started at its best level was left without a quality range (setting one reloads the video on webOS 25), and after a seek the stream fell to 1080p for about half a minute (seen on a webOS 25 TV). A level picked by hand in YouTube's quality menu is left as it is.
+ Playback speed: a live stream plays at 1x. Faster, it reached the live edge and then stalled for about 2 s every 5 s (seen on a webOS 25 TV), and YouTube offers no speed there either: a speed picked on a live stream is refused with a notice, and a speed set before is used again on the next video that is not live.
+ Max Thumbnail Quality: a finished check no longer refills the allowance for on-screen checks, which had stopped capping them during a scroll. Once that allowance is spent, the newly loaded tiles are checked next, not after the screen goes quiet behind on-screen ones it no longer lets through.
+ Update available and What's New: when both were due, waiting on "Who's watching", the Update window could open over What's New and leave it on the page behind it, with no way to close it. They now open one after the other.
+ Notifications: one updated just as its time ran out (Paused / Playing on the play/pause shortcut, say) stays on screen; it was gone a second later.
+ Notifications: the same message twice in a row, before the first was on screen (as when the app comes back to the front), shows once; it was shown twice ("Video quality upgraded to 1080p").
+ Fit Page Beside Menu: switched off, the menu is no longer measured every 2 seconds, which made the TV lay out the page each time; and a menu YouTube makes again no longer leaves the old one's watcher behind.
+ Show Watch Time With the Clock: coming back to the app with the video still playing counts on; that time was left out until the next pause and play.
+ Type in Search with a Keyboard: leaving the search page within a moment of the first key no longer stops typing on the on-screen keyboard for the rest of the session.
+ Playback speed: another video opened within 25 seconds of a speed change is left alone. The check after the speed change's reload carried on on it, and could move it to the old video's position or set the 1080p cap on it.
+ DeArrow: switched off, it frees the thumbnail copies it kept as well as putting YouTube's titles and thumbnails back. They stayed in memory, up to the thumbnail budget, for the rest of the session. From NicholasBly's 0.8.5 build 3 (fork watch #107).
+ SponsorBlock: the switch applies at once, and a hash change within the same video keeps the handler, so its segments and Skip Segments Once's memory stay. From mirijanristic's fork, as are the fixes below.
+ Opening the settings during the OLED blackout ends the blackout; the panel used to open unseen beneath it.
+ Auto Login: after coming back to the app, the account selector is skipped only for 15 seconds. It used to stay on, so opening the profile picker later pressed OK by itself.
+ Thumbnails: a video in a thumbnail test ("Test & Compare") gets its own sharp thumbnail instead of the small 320x180 one.
+ Skip to Next / Previous Chapter says "No chapters found" on a bar without chapter markers, and a second press while chapters load is ignored.
+ The clock is right again as soon as the TV comes back from standby, and stays on the minute.
+ With Ad Blocking off, player requests no longer carry the no-ad flag.
+ A voice launch without a query no longer searches for "undefined".
+ Remove AI Videos, Remove Shorts and Remove Live / Upcoming / Members-Only Videos also apply to the videos beside and under the player. They did so only when one of the feed filters (Hide Watched Videos, Hide Videos Shorter Than, Blocked Channels, Hide Videos Whose Title Contains) was on as well, so a video found to be AI stayed in the row beside the player. Found while testing in the webOS TV Simulators.
+ YouTube Logo: the Premium (or Default) wordmark stays when the app comes back from the background or after a long idle. YouTube then drew the header again with its own wordmark, and it stayed until the next page change. The wordmark is now set by a stylesheet rule, as Hidden always was, which wins over YouTube's own each time it draws the header; nothing polls for it any more. From NicholasBly/youtube-webos#214 (fork watch #96).
+ `src/yt-fixes.js` is gone: nothing loaded it, so its search history patch never ran. `yt-fixes.css` stays.

## Docs

+ The README is up to date: the About tab and Playback Speed Control are in the settings, the speed actions in the remote's list, and 0.9.0 to 0.9.2 in what this fork adds. Preview Picture Fix and Show Preview Diagnostics, which no longer exist, gave way to Fix Black Tile Previews, and the release steps say how a draft gets its version.
+ The README has moving pictures: the remote and what each colour button does, the settings panel going through its tabs, fox tracks over the releases, and the fox asleep at the end. The About tab has its screenshot too.
+ The README's Filters table has Remove Mixes, Hide Videos Older Than and Hide Repeated Videos, and what this fork adds in 0.9.2 lists the features since the queue.

## Tests

+ Build & Test runs read-only: the artifact cleanup, which needs to write, is a job of its own that runs none of the repository's code. The sync branch's tests are started only when upstream left `.github/` as this fork has it, since that run takes the sync branch's own workflow file.
+ Line endings: LF in every file (`.gitattributes`), the Windows `.cmd` files CRLF. The files were half CRLF, half LF, and seven of them ended in a lone carriage return, which made git take them for binary files (no line diffs). Nothing else in them changed.
+ The upstream sync pull request gets Build & Test: "Sync upstream" starts it on its branch. GitHub starts no workflow for what a workflow's own token pushes or opens, so that pull request had no tests until now. It runs on a branch made for the commit whose `.github/` was checked, so a later push to the sync branch is not run unread; an open sync pull request also gets the newest main merged in each day, so what is tested is what merging it gives; and two sync runs never overlap.
+ Lint in CI (`npm run lint`, the whole repository). Fixed what it found: unused names, invisible characters written as themselves in `adblock.js` (now `\u200B` and the like, the same characters), and in the tests. `src/vendor` (third-party code) is left out, and `var` is allowed in `perf_mon.js` and `hooks/buffer-limit.js`, written that way.
+ `bench/ci.sh --late`: every test with the page already loaded when the userScript runs, as on a TV (`bench/late-injection-preload.cjs`). jsdom had the page still loading, which is how the first video without a player and the previews taken for videos went unseen. `npm run coverage` runs this way, so CI runs every test both ways.
+ `bench/speed-engine-test.cjs`: the speed's audio engine on a fake WebAudio clock, decoder and `<video>`. Each decoded sample carries its own content time, so the test checks that what is queued is the content the picture shows when it plays (within 60 ms), at 0.5x, 1.25x and 2x, with no gaps or overlaps, and again after a pause, a seek and a stall; that a video clock 3% fast or slow is held in step by soft corrections; that decoded audio is kept to a few seconds; and the errors and configuration races. `bench/speed-mse-test.cjs`: the MediaSource hook on a fake MediaSource and `<video>`: the video init's time scale, every time converted (timestampOffset, append window, buffered, remove, duration), the stand-in audio SourceBuffer's events in a real one's order, abort(), changeType(), its errors and the 60 s it keeps behind, and the `<video>` in content time and let go for the next video. `bench/buffer-limit-test.cjs`: the memory cap alone and under the speed hook. Of 40 bugs put back one at a time, 34 make them fail; the other six change nothing the app does (a guard backed by another, or the same result reached another way). Coverage: `audio-engine.js` 22% to 88%, `mse-hook.js` 23% to 92%, `buffer-limit.js` 34% to 89%.
+ The Force Video Codec and SponsorBlock labels tests ran the source under a made-up file name, with lines shifted, so coverage counted none of it (18% and 40%). They now run it under its own path, lines and columns as in the file: 100% and 99%. Overall line coverage: 61% to 68%.
+ `npm test` runs `tools/fork-watch-test.py` too, skipped when there is no Python 3 (it fails then in CI).
+ `bench/speed-core-test.cjs`: the playback speed's core without a TV. The WSOLA stretch gets sine waves at every speed: the output lasts 1/speed of the input and keeps the pitch and the loudness, whatever pushes and pulls it is cut into, and stereo stays in step. The MP4 and WebM parsing gets small files built in the test: AAC and Opus configs, the time scale rewrites (only the time scale changes; one is added where a WebM has none), and the frames with their times and bytes, also fed one byte at a time. Twelve bugs put back in the code one at a time, earlier fixes among them, each make it fail. It found nothing wrong in the code as it is. Coverage: `wsola.js` 1% to 98%, `containers.js` 7% to 92%.
+ Fork watch: a report no longer pings anyone or touches other repositories. An `@name` in a commit, pull request or issue title notified that user, a `#123` linked to (and showed up on) this repository's issue of that number, and each upstream pull request or issue listed got a "mentioned this" entry on its timeline; the links now go through redirect.github.com, as Dependabot's do, and commits link to the fork's own page. A run no longer fails for good on one branch GitHub cannot compare (skipped, and reads are asked again on a server or network error), a branch over 250 commits ahead is read to its newest commit (past 1,000, the newest 1,000), a fork with a branch GitHub could not compare is read again in the next run, `GH-123` and github.com issue addresses in a title are neutralised too, a report over GitHub's 65,536-character limit is cut instead of failing every day, the memory of reported commits stays under that limit too, and a run started by hand waits for the scheduled one. `tools/fork-watch-test.py` (in CI) checks each of these with GitHub's API faked.

## [0.9.1] - 2026/11/02

The app is now called **YouTube Foxtended**. An About tab with an update check and What's New after an update, YouTube's "most replayed" graph above the seek bar, the Speed menu on surround videos, and fixes from testing on webOS 25. Ships both packages: `_webOS22+.ipk` for webOS 22 and newer, and the legacy `.ipk` for webOS 3-6.

## Added

+ **Show Most Replayed Graph Above the Seek Bar** (Player, off by default): YouTube's "most replayed" curve, drawn just above the seek bar whenever the controls are on screen, so the popular parts of a video can be seen while seeking. The TV client is not sent the data, so it is asked from YouTube's web watch-page data, once per video (about 10 kB). Nothing is shown for a video YouTube has no graph for: new or little-watched videos and live streams. From NicholasBly/youtube-webos#211 (fork watch #73).
+ **About** tab in the settings: the version, the update check (Check for Updates, on by default), Show What's New After an Update (on by default), and Support with the Ko-fi and project pages as QR codes, with Open in Browser buttons on a TV that lets the app start the browser (not webOS 25). Once a day the app reads its Homebrew Channel listing (repo.json, or repo-webos22.json for the webOS 22+ build) from GitHub; a newer release opens an **Update available** window on a browse page, never over a video, with the release notes since the installed version. With the Homebrew Channel on the TV it offers **Update** (the package goes to the Homebrew Channel's installer, which installs it from the release; the app then closes) and **Skip**; without it, only **OK**, with the release page's address to install from a computer. After an update, a **What's new** window shows the installed version's notes once. The notes are read from CHANGELOG.md on GitHub when a window opens, not bundled.
+ A **Support** section and a Ko-fi badge in the README, and a Sponsor button on the repository page.

## Changed

+ Homebrew Channel: the entry is called **YouTube Foxtended** (with "(webOS 22+)" for that package), and its page shows a description.
+ About and the README say how updates come: press **Update** on this app's entry in the Homebrew Channel, or install from a computer. They no longer say updates come by themselves: the Homebrew Channel offers them, it does not install them.
+ The settings heading says **YouTube Foxtended** instead of YouTube Extended.
+ Separate Settings for Each Account: guest mode keeps nothing. Each guest session starts from the shared settings, as a new account does, and what is changed in it lasts until it ends (the TV's own settings, such as Auto Login, are still kept). Guest settings a previous version stored are removed.

## Fixes

+ Playback speed: 1.25× has the 1080p cap too. On a 2160p60 video YouTube fell to 480p there and it reached about 1.17×. A fall below the cap at any speed is put right when it lasts, a few times at most.
+ Playback speed: YouTube's Speed menu lists all the speeds on a video with surround audio too. YouTube limits it to Normal there, as it cannot speed that audio up; off 1x the speed engine plays the video in stereo, and at 1x the surround track comes back.
+ What's New: after an update it no longer gets lost when "Who's watching" stays up for over a minute. The version counts as seen only when the window opens, so it comes on the next start.
+ Playback speed: a speed change soon after a video started could leave the picture waiting at 0 while the player buffered at its position, until the speed was changed back. The check after the reload now goes on after the video has played, and seeks to the position when that lasts 3 seconds. Seen on webOS 25, more often while the network was busy.
+ What's New and Update available: Up and Down scroll the release notes. YouTube put the box back to its top after every step, so only the start of the notes could be read.
+ DeArrow thumbnails: a live stream keeps YouTube's thumbnail instead of a grey placeholder, with the Random, Start, Middle or End frame fallback. YouTube has no such frames for a live stream and answers with a placeholder image, which was taken for the frame. In since 0.9.0.
+ Show Most Replayed Graph Above the Seek Bar: the time labels stay on top of the graph and readable.
+ About on webOS 25: Open in Browser is gone and the update note no longer says the Homebrew Channel is not installed, as the app cannot start the browser or ask about the Homebrew Channel there.
+ Tile previews on webOS 3-6 show their picture: a focused tile played the preview's sound over a black tile (#67, an OLED C9 on webOS 4.10). A preview does not play inside the tile: YouTube's one full-screen player is scaled down onto it, under the browse page, and on webOS the video is a hole punched through the page down to a hardware plane. On that TV the browse page's full-screen surface drew a black background over the player. While a preview plays, the elements over the middle of its video that draw anything of their own now lose it until it stops; on the C9 that is the one surface. It can be turned off with **Fix Black Tile Previews** (UI Tweaks, webOS 3-6 only, on by default). Found with a diagnostics build the reporter photographed, round by round; thanks to dayuanpan for testing.
+ Settings panel: Up and Down stay among the open page's own controls and reach the tabs only from the top one, and Down from the tabs goes to the first control. On a long page (UI Tweaks) Up jumped from a lower row to the tabs once the top rows had scrolled up behind them, so the top of the page could not be scrolled back into view with the remote; Down from the tabs landed in the middle of a scrolled page.
+ Playback speed works on videos with Dolby audio. A TV with surround is given AC-3 or E-AC-3 (Big Buck Bunny 4K60 is one), which the speed engine cannot decode, so the speed fell back to 1x with "Playback speed not available for this video". Off 1x the player is now offered only AAC and Opus audio when the video has them; at 1x the Dolby track comes back.
+ Show Video Quality Next to the Title: the tag sits on its own line, lined up with the channel line above it. On webOS 25 it wrapped there anyway, pushed in by its left margin.
+ DeArrow: the logo shows on every tile with a crowdsourced title or thumbnail, also on one YouTube drew before DeArrow answered. Its title and thumbnail were rewritten in place, but the logo only came the next time YouTube drew the tile; now it is drawn in front of the tile's last line until then, looking the same.
+ Force Max Quality on webOS 25: a video resumed part-way (opened from its home screen preview, or from the history) no longer stays stuck loading. The quality switch reloads the video, and the reloaded video sometimes waited at the start while the player waited at the resume point; it is now moved back to that point once it has loaded and still not caught up. From Bouliw's fork, webosbrew/youtube-webos#493 (fork watch #76).
+ Force Max Quality: it waits until the player has listed the video's quality levels. Before that it paused and resumed a playing video for nothing and could say "Video quality upgraded" without a change; the toast now only comes once the quality has moved. A request at the start that did not go through is tried again on the next buffering instead of the video counting as done. From voyagen's fork (fork watch #66).

## Docs

+ The banner, the social preview, the panel screenshots in the README and the release titles use the name YouTube Foxtended.
+ The README's Filters table lists Remove AI Videos and Mark AI Videos. Remove AI Videos works on the home screen, browse tabs, search and the lists that continue them, from the second time a video is listed; like the other list filters it leaves playlist pages alone.

## Build

+ The old cone icon (`assets/icon.svg`) is no longer in the packages: nothing used it, and the app and the Homebrew Channel show `icon.png`. An unused SponsorBlock icon (`src/icons/PlayerInfoIconSponsorBlocker.svg`) is removed too. So are the old local test runner `bench/run-all.sh` (CI runs `bench/ci.sh`) and the two Windows build scripts for the performance monitor.
+ Pull requests that are not drafts get an automatic review that only comments (`.coderabbit.yaml`): it does not edit the description, label or commit.
+ CI keeps its artifacts (the test build's .ipk and the coverage report) for 7 days instead of 90, and each run deletes the oldest artifacts once all of them together pass 400 MB, as in MultiUploader's build.
+ A draft or pre-release build shows its commit in the settings heading ("YouTube Foxtended 0.9.1 (a1b2c3d)"), and its release notes end with the same "Build:" line. Publishing a full release builds its packages again from the same commit without it, and takes the line out of the notes. A refreshed pre-release keeps its version, so the commit is what tells one build of it from the next; a tester can quote it in a report.

## [0.9.0] - 2026/10/28

Playback speed on webOS: 0.25× to 2× with the pitch kept, from YouTube's own Speed menu or the button mapping. From NicholasBly/youtube-webos PR #194, a port of webosbrew/youtube-webos PR #484, with gorrdy's fixes (fork watch #32). Ships both packages: `_webOS22+.ipk` for webOS 22 and newer, and the legacy `.ipk` for webOS 3-6.

## Added

+ **Playback Speed Control** (Player, on by default): webOS ignores the video's playback rate, so the video decoder stays at 1×, the container timeline is rescaled and the audio is time-stretched (WebCodecs AudioDecoder + WSOLA), which keeps the pitch. YouTube's Settings > Speed menu is unlocked, and the button mapping gets **Playback Speed +**, **Playback Speed −** and **Playback Speed Reset (1x)**. Needs WebCodecs (Chromium 94+): the legacy webOS 3-6 package and likely webOS 22 do not get it. At 1× playback is not touched, and every launch starts at 1×.
  + A speed change keeps the position (YouTube's reload started up to 25 s early on webOS 25).
  + Above 1.25× the video plays at 1080p at most: the TV cannot decode 2160p fast enough (at 1.5× it dropped 85% of the frames). Back at 1×, Force Max Quality applies again.
  + Turning the option off goes back to 1× at once.
  + Yellow is not taken: it keeps YouTube's search unless a speed action is mapped to it.
+ **Show Video Quality Next to the Title** (Player, off by default): the quality the video plays in ("1080p60", "2160p60 HDR") as a small tag after the line under the title in the player. It follows the adaptive stream when it switches quality. From NicholasBly/youtube-webos#204 (fork watch #51).
+ **Show Watch Time With the Clock** (Interface, off by default, needs Clock in UI): after the time, how long videos have played since the app started ("14:05 · 1h 05m watched"). Only playback on the watch and Shorts pages counts, not pauses, buffering or previews. From NicholasBly/youtube-webos#203 (fork watch #51).
+ **Remove AI Videos** and **Mark AI Videos** (Filters, both off by default): videos YouTube itself labels "AI" (altered or synthetic content). Mark draws an "AI" badge on their tiles; Remove (needs Ad Blocking) drops them from lists once they are known. The label is not in the TV's list data, so each tile on screen is looked up once on YouTube's web API (two at a time, 5 s timeout, a minute's pause after a 429); a confirmed video is remembered for 30 days (`ytaf-ai-videos`, up to 2000), so Remove takes effect the next time it would be listed. The two are mutually exclusive. From NicholasBly/youtube-webos#209 by simonovAlexey (fork watch #60).
+ **Hide Recommended Videos Under the Player** (Filters, off by default, needs Ad Blocking): the rows of recommended videos under a playing video go, and no more of them are loaded. The row of the playlist the video plays from stays, and so does autoplay. Requested in NicholasBly/youtube-webos#207 (fork watch #58).
+ The settings heading shows the version: "YouTube Extended 0.9.0". From NicholasBly/youtube-webos 0.8.5 build 2 (fork watch #58).
+ **Search: Upload Date** (Interface, Any Time by default): searches send YouTube's own upload date filter (last hour, today, this week, this month or this year). YouTube applies it loosely: the results lean to that window, but an older video can still turn up. A filter, not a sort: YouTube no longer sorts search results by upload date. A filter YouTube already sends (a channel's own search) is left alone. From NicholasBly/youtube-webos#204 (fork watch #51).

## Changed

+ **DeArrow** (UI Tweaks, now a section of its own, still off by default) is the one from NicholasBly/youtube-webos#200 by @magicsk (fork watch #58), with the extension's own rules and title formatter:
  + **Crowdsourced Titles** and **Crowdsourced Thumbnails** switch on and off separately. A thumbnail is drawn as a 16:9 copy as wide as Max Thumbnail Quality makes the tiles around it.
  + **Without a Crowdsourced Thumbnail**: a Random Frame (the extension's default; YouTube's start frame stands in until DeArrow's server has rendered it), YouTube's Start, Middle or End Frame, the Original, or Blank.
  + **Title Formatting** (webOS 22+ package): Title Case, Sentence case, lower case, First letter uppercase or Capitalize Words, for every title, crowdsourced or YouTube's own; Title Case by default on an English TV. **Remove Emojis and Fancy Text** goes with it.
  + **Show the DeArrow Logo on Crowdsourced Titles/Thumbnails**: the logo next to "4K" on a tile whose title or thumbnail the community submitted.
  + Tiles already on screen are rewritten when an answer comes, not only the ones YouTube draws after it, and turning DeArrow off puts YouTube's own titles and thumbnails back at once.
  + Branding is still asked by hash prefix, as SponsorBlock is (upstream asks by video id), and one request serves every video of the page under the same prefix. A video's id goes to DeArrow only with a frame of it: the thumbnail server, and the random frame's time of a video nobody submitted anything for.
  + A TV that had **DeArrow: Replace Clickbait Thumbnails** off keeps YouTube's thumbnails (Crowdsourced Thumbnails off).
+ **Show Remaining Time / End Time** (Player): the on/off switch is now a choice of Off, Remaining ("-41:58"), End Time ("ends 21:45") or Both ("-41:58 · ends 21:45"), so the end time can be shown alone, as Kodi does. Still only while the seek bar is on screen. A switch that was on becomes Both. From NicholasBly/youtube-webos#195.
+ The app no longer turns off the browser's cross-origin checks (`allowCrossDomain` in appinfo.json). Every outside service it uses (SponsorBlock, DeArrow, Return YouTube Dislike, the thumbnail check) allows it anyway. From gorrdy's fork.

## Fixes

+ Ad Blocking, Shorts and the feed filters now also apply to the first home screen after a fresh start. YouTube's page fetches it before the userScript is injected, so its ad tiles ("Sponsored") and Shorts stayed until the next page. Max Thumbnail Quality applies to it too. From aktiwers' fork (webosbrew/youtube-webos PR #488, fork watch #41).
+ Playback speed: the audio of a whole video was kept in memory; now only the last 60 s behind the playhead are.
+ Reduce Telemetry & Tracking: a channel tab on the Subscriptions page could show another channel's videos until a restart. The tab placeholders and the continuations that fill them keep their own `trackingParams` now, which the TV matches them by; everything else is still blanked. From NicholasBly/youtube-webos PR #196 by anilkusaksiz (fork watch #51).
+ After a video screensaver (Aerial, for example) started on a paused video, the picture stayed frozen for about 20 s when playback resumed. A video that resumes after a pause of 30 s or more and does not move within 2 s is seeked in place, so YouTube rebuilds the player at once. From NicholasBly/youtube-webos PR #198 by magicsk (fork watch #51).
+ Settings panel: a page longer than the panel (Interface, UI Tweaks) now scrolls with the remote. YouTube puts every element that scrolls back to its top, so the focus went below the panel's edge and the page stayed put.
+ Settings panel: wrapped labels, the Separate Settings status line and the notes on UI Tweaks line up with the labels above them; Video shelf opacity, UI Brightness and Previews With Sound line up with the checkbox rows.
+ Hide Recommended Videos Under the Player: the grey placeholder tiles YouTube kept under the player once the rows were gone are hidden (seen on a webOS 25 TV).

## Build

+ CI actions are pinned to commits, and the checkout no longer keeps the token where nothing pushes. From gorrdy's fork.
+ After a release, the next push to main starts a draft of the next version by itself (0.8.8 → 0.8.9).
+ A tested draft can be published as a pre-release: testers can download it while the Homebrew repo stays on the latest full release. Later pushes to main refresh that pre-release in place (its tag, packages and notes) instead of starting another draft. "Immutable releases" is off for the repository, as it locks a published pre-release for good.
+ The daily fork watch also lists issues opened on the upstream repositories since its last run.
+ `bench/ai-label-test.cjs` and `bench/ai-filter-test.cjs` (both packages) for Remove / Mark AI Videos; `bench/chrome38-env.cjs` also removes `Object.hasOwn`.
+ `bench/dearrow-test.cjs`: DeArrow on both packages (lookups, titles, thumbnails and their fallbacks, the badge, turning it off, the old switch, title formatting on webOS 22+ only); `bench/feed-features-test.cjs` covers Hide Recommended Videos Under the Player.

## [0.8.8] - 2026/10/20

Feed filters, DeArrow, the original audio over dubbed tracks, separate settings for each account and a page that fits beside the open menu. Features from MickLesk's fork (fork watch #26) and Dazzyelv's fork (fork watch #29), and fixes from a security review of 0.8.7. Ships both packages: `_webOS22+.ipk` for webOS 22 and newer, and the legacy `.ipk` for webOS 3-6.

## Added

+ **Fit Page Beside Open Menu** (UI Tweaks, off by default): while the left menu is open, YouTube slides the whole page right without shrinking it, so its right part leaves the screen and the menu covers the first letters. The page is now shrunk to fit beside the open menu, and returns to full size when the menu closes. Works with both ways YouTube moves the page: a transform, or a left margin (webOS 25). From Dazzyelv's fork (fork watch #29).
+ **Separate Settings for Each Account** (Interface, off by default). Each YouTube account on the TV keeps its own settings: ad and shelf filters, SponsorBlock, theme, button mapping and the rest. The settings that belong to the TV stay shared: Bypass Nag Screens, Auto Login, the codec, the emoji fix, the cast block, the pointer button, keyboard search, Load Rows Ahead, Disable Animations and the Start Page. An account seen for the first time starts from the shared settings, and picking another account on "Who's watching" switches the settings without a restart. The account is told from YouTube's own identity record; the profile is named by a hash of its id fields, so no account id is stored, and tokens are never read. If the account cannot be told, the shared settings stay in use and the panel lists the record's field names (not their values) for a bug report. Turning the option off makes the settings in use the shared ones.
+ **Prefer Original Audio over Dubbed** (Player, off by default): on a video with dubbed audio tracks, uploaded or auto-dubbed, only the original track is offered to the player, so the video plays in its own language. The original is the track YouTube's format tags call original, otherwise the one it marks as default. From MickLesk's fork.
+ **Feed Filters** (Filters, need Ad Blocking): **Hide Watched Videos** (90% or more of the red bar; the History, the Library and playlists keep them), **Hide Videos Shorter Than** (1 to 20 minutes), **Blocked Channels** and **Hide Videos Whose Title Contains**. They apply to Home, Subscriptions, search, channel pages and the videos beside the player. The two lists are edited in the panel, with a text box that takes the TV's keyboard or a USB/Bluetooth one; while a video plays, the panel also offers to block its channel. From MickLesk's fork.
+ **More Options in the Long-Press Menu** (UI Tweaks, off by default): holding OK on a video offers "Block channel". Where YouTube opens its feedback panel instead of a menu, a menu takes its place with Play, Watch later, Save to playlist, "Not interested", "Don't recommend channel" and "Block channel"; the two feedback entries are sent to YouTube as its own panel would. From MickLesk's fork, after TizenTube.
+ **Start Page** (UI Tweaks): the app can open on Subscriptions, the Library or the History instead of Home. A launch into a video, a cast or a voice search is left alone. From MickLesk's fork.
+ **Left/Right Seek Step** (Player, YouTube's default): while the player controls are hidden, Left and Right seek by 5, 10, 15, 30 or 60 seconds, and quick presses add up to one seek. With the controls on screen the keys move along them as before. From MickLesk's fork.
+ **DeArrow** (UI Tweaks, off by default): titles, and optionally thumbnails, submitted by the community in place of clickbait ones (dearrow.ajay.app). Like SponsorBlock, a request names only the first four characters of the SHA-256 of a video id, never the id. A video looked up for the first time gets its new title on the tiles YouTube draws after the answer comes, and on every later page. From MickLesk's fork.
+ **Waits for the network** at launch: when the TV opens the app before it is online (autostart), the launcher shows a note and opens YouTube by itself once the network is back, instead of YouTube's error page. OK opens it at once. Idea from webosbrew/youtube-webos PR #487 (#326).

## Changed

+ **Return YouTube Dislike is off by default.** Every video opened sends its id to returnyoutubedislikeapi.com, a third party, so it is now switched on by choice. Applies to new installs; a TV that already has saved settings keeps the switch as it was.
+ SponsorBlock asks the official server (sponsor.ajay.app) first, and the community mirror (sponsorblock.inf.re) only when the official one fails.
+ The launch and relaunch log lines name the launch parameters without their values, which can hold a search, a voice query or a cast pairing code.
+ The app is called **YouTube** on the TV (the home screen, the inputs list), instead of YouTube AdFree.
+ Force Previews is renamed **Previews With Sound**: the YouTube setting it sets is the one for previews with sound, not previews on or off. Where YouTube shows no previews (webOS 25) it has no effect.

## Fixes

+ Force Max Quality: a 1440p60 video stayed in 720p, as any named level counted as the best; the video's own best level is the target now.
+ Force Video Codec: with a codec pinned (e.g. AV1), the player's startup probes with `framerate=` or `width=` were declined, so every 60 fps format was dropped and a 1440p60 video played in 480p30. The probes get the TV's true answer now.
+ Remove Shorts: Shorts in search results (sent as lockups in an ordinary row) stayed in; they are removed now. Remove Top Live Games and Remove Most Relevant also know the Hungarian row titles.
+ Block the channel of this video (panel): the button never showed on webOS 25, where the player gives no author; the channel now comes from the title line.
+ The History page is filtered too (channels, title words, Shorts), and DeArrow and the long-press entries reach it; it keeps watched videos as before.
+ DeArrow: every answer names about 170 videos, and caching all of them pushed the videos on screen out of the cache, so their new titles never showed. Only the asked videos are cached now.
+ SponsorBlock: Auto Skip to Highlight was undone on a partly watched video, as YouTube seeks to the saved position right after; the jump is repeated once.
+ Toggle Comments (and the description and save shortcuts) said "Comments Unavailable" when YouTube is not in English (webOS 25); the buttons are found by what they do, not by their English label.
+ Scroll Wheel Seeks did nothing on webOS 25, which marks the focused bar differently.
+ Show Time Remaining: hidden on live streams, where webOS 25 gave a countdown to the live edge.
+ YouTube Logo: the Premium logo went back to YouTube's own after "Who's watching"; it is applied again.
+ Keyboard search: on webOS 25, Enter typed an extra letter instead of searching; it presses the on-screen search key now.
+ Guest Mode: Hide Sign-in Buttons did nothing on webOS 25: the Home nudge is hidden on the page (focus moves on to the menu), and the Sign in button of the Subscriptions and Library promo is removed.
+ Fox theme with OLED-Care: the notifications were brown, not black.
+ Opening the app again while it runs (its icon, `ares-launch`) no longer reloads it and jumps to Home: only a relaunch that brings a video, a search or a cast opens something new.
+ Blocked Channels and Hide Videos Whose Title Contains: adding a name that is already in the list says so ("Already blocked", "Already in the list") instead of doing nothing.
+ Return YouTube Dislike: the label follows YouTube's language ("Diszlájkok" beside "Lájkok" in Hungarian, 15 languages, English otherwise), and on webOS 22+ the count is written the way YouTube writes its like count ("4,3 E").
+ Return YouTube Dislike: the video id is URL-encoded in the API request.
+ Settings panel: a page longer than the room under the tabs was cut off at the panel's bottom edge instead of scrolling, as ui.css counted 15vh for the heading and the tabs, which take more. The room is now measured when the panel opens, and moving with the arrows scrolls the focused row into full view; the first and the last control take the page to its top and its end, so a note or margin below the last control is reached without the Magic Remote wheel. The new Browsing rows went to the UI Tweaks tab, so the Interface tab is as long as in 0.8.7.

## Tests

+ The bench tests press keys as trusted events, as the remote does: the app ignores untrusted key events, so the panel tests had never opened the panel. `jsdom` is a dev dependency.
+ The bench tests follow the six-tab settings panel, the thumbnail upgrade done inside the response, the "4.3k" dislike format, and JSON.parse staying hooked as a pass-through. The tests of the spatial-navigation polyfill, removed in 0.8.6, are gone.
+ `bench/feed-features-test.cjs`: the feed filters and the pages that keep watched videos, Prefer Original Audio, the long-press entries and their actions, DeArrow (hash prefix, rewrite, cache), the panel's list editors, the seek step and the Start Page.

## [0.8.7] - 2026/10/12

No more "Are you still watching?" pauses, a clock that can show the date and stay on during playback, remaining time and end time, muted previews, and about 5.6 KB smaller packages. Features from MickLesk's fork, mirijanristic's fork and the webosbrew/youtube-webos issue tracker, found in a review of the whole youtube-webos fork network (178 repositories). Ships both packages: `_webOS22+.ipk` for webOS 22 and newer, and the legacy `.ipk` for webOS 3-6.

## Added

+ **Clock in UI** (Interface) now has three choices: Off, Time, or Date and Time. The date is the TV language's short form ("Oct 12, 2:05 PM", "okt. 12. 7:15"). It replaces the Display Time in UI switch; a clock you had on stays on, showing the time (NicholasBly/youtube-webos#126).
+ **"Are you still watching?" no longer pauses the video.** The prompt is taken out of the player responses; it is one of the nag screens **Bypass Nag Screens** (on by default) skips. From MickLesk's fork (webosbrew/youtube-webos#86, webosbrew/youtube-webos#250).
+ Ad Blocking also removes the "Includes paid promotion" banner at the start of a video. The shopping and merch QR codes were already removed. From MickLesk's fork (webosbrew/youtube-webos#340, webosbrew/youtube-webos#385).
+ **Don't Turn On Subtitles by Themselves** (Player, off by default): videos that YouTube starts with subtitles on start without them. Turning them on by hand, and Turn On Translated Subtitles Automatically, still work. From MickLesk's fork (webosbrew/youtube-webos#57).
+ **Show Remaining Time and End Time** (Player, off by default): "-41:58 · ends 21:45" in front of the duration under the seek bar, refreshed once a second while the controls are on screen. Live streams show nothing. Idea from MickLesk's fork.
+ **Keep the Clock On During Playback** (Interface, off by default, needs Clock in UI): the clock stays on over the video instead of hiding while it plays. The OLED black overlay and hidden controls still cover it. From DavidVodus's pull request webosbrew/youtube-webos#481 (webosbrew/youtube-webos#419).
+ **Mute Video Previews** (UI Tweaks, off by default): the previews that play on a focused tile start muted; the sound comes back when the video is opened. From MickLesk's fork and webosbrew/youtube-webos#25.

## Fixes

+ Reduce Telemetry & Tracking blanks `trackingParams` at every depth of a response, with one pass over the response text before it is parsed, instead of walking the parsed response down to depth 15 afterwards. `clickTrackingParams` stays, so endcards still open. From mirijanristic's fork.

## Changed

+ Every stylesheet of the app goes into the page as one `<style>`, written once, instead of one per file: about 5.6 KB smaller packages and less CSS parsing at startup. The CSS itself is unchanged. From mirijanristic's fork.
+ The JSON.parse and JSON.stringify hooks keep their `try`/`catch` in a small function of its own, since webOS 3's engine does not optimise a function that contains one; the hooks run on every parse and stringify the app makes. From mirijanristic's fork.
+ The Noto Sans Arabic and Noto Sans Math fonts that the webOS 3 and 4 emoji fix falls back to come in through a link of their own, and only on those TVs; webOS 5 and 6 no longer download them.

## [0.8.6] - 2026/10/12

Bug fixes and features from mirijanristic's fork and from the NicholasBly/youtube-webos issue tracker, each checked against this codebase first. Ships both packages: `_webOS22+.ipk` for webOS 22 and newer, and the legacy `.ipk` for webOS 3-6.

## Added

+ **Remove Upcoming Videos** (Filters, off by default): hides upcoming streams and premieres (NicholasBly/youtube-webos#155).
+ **Remove Members-Only Videos** (Filters, off by default): hides videos only channel members can watch. Both filters read YouTube's badge type, not its text, so they work in every language (NicholasBly/youtube-webos#115, NicholasBly/youtube-webos#163).
+ **Load Rows Ahead** (Interface, on by default): the next rows are requested four rows before the end of the home screen, a browse tab or search, so a fast scroll no longer reaches rows that have not loaded yet. From mirijanristic's fork.
+ **Smooth (SD)** Thumbnail Strategy: 640x480 thumbnails from the first frame, with no low-to-high swap, and the quality checks pause while you move with the arrow keys. From mirijanristic's fork.
+ **Turn On Translated Subtitles Automatically** (Player, off by default): when a video starts, subtitles switch to your Auto-Translate Subtitles language, the video's own track if it has one, otherwise the auto-translated one. One try per video plus one retry if YouTube resets it; turn subtitles off and they stay off for that video (NicholasBly/youtube-webos#181).
+ **Type in Search with a Keyboard** (Interface, on by default): on the search page a USB or Bluetooth keyboard types into the search: letters, space, punctuation, Backspace, and Enter to search. Digits count as typing only right after a letter, so the number-key shortcuts keep working (NicholasBly/youtube-webos#82, NicholasBly/youtube-webos#156).
+ **Jump to Live** shortcut action: takes a live stream back to the live edge (NicholasBly/youtube-webos#148).
+ **Show Video Quality on Start** (Player, off by default): shows the quality a video plays in a few seconds after it starts (NicholasBly/youtube-webos#72).
+ **Settings Button for the Pointer** (Interface, on by default): moving the Magic Remote pointer shows a fox button in the top-right corner that opens and closes the settings, for remotes with no colour buttons (NicholasBly/youtube-webos#189).
+ **Disable Animations** (Interface, off by default): turns off YouTube's UI transitions and animations (NicholasBly/youtube-webos#142).
+ **UI Brightness** (UI Tweaks, 100% by default): dims YouTube's menus and thumbnails down to 40%, never the playing video or the settings panel (NicholasBly/youtube-webos#83).
+ The app asks the TV not to start its screensaver while a video (including a Short) is playing, for TVs that ignore the existing workaround (NicholasBly/youtube-webos#46).

## Fixes

### SponsorBlock

+ A server that stalled halfway through its answer blocked the fallback server, the retries and the periodic re-check for good. One 5-second deadline now covers the whole answer, and Return YouTube Dislike uses the same deadline. From mirijanristic's fork.
+ Overlapping segments (for example a self-promotion inside a sponsor) could be missed after a seek, or show "Skipped" over and over without skipping. The outer segment is now skipped, and a manual segment inside it is offered first. From mirijanristic's fork.
+ A short video length reported before the real one cut segments off for the rest of the video. They get their full length back once the real length is known. From mirijanristic's fork.
+ At the start of a video, a manual segment could be skipped along with the automatic ones before it, a very short opening segment could make the player seek again and again, and "Skip Segments Once" was ignored there. The chain now stops at the manual segment, never loops, and respects the setting. From mirijanristic's fork.
+ When the player loaded slowly, segments were not skipped and the highlight jump was lost. SponsorBlock now waits for the player and catches up as soon as it appears. From mirijanristic's fork.
+ Segments sometimes did not show on the progress bar, and the watchers looking for the bar could pile up. Both progress bar layouts are found now, and only one watcher runs. From mirijanristic's fork.
+ The "Exclusive Access" full-video badge could never appear because the category was never requested. It is requested now (it is only a badge, nothing is skipped). From mirijanristic's fork.
+ Videos with no segments, or only a full-video badge, still ran the progress bar machinery. It now starts only once there is something to draw.

### Ad Blocking

+ Ads and Shorts in a continuation or action list sent along with a page's main content got through. They are filtered too now. From mirijanristic's fork.
+ When a response carried both received actions and received endpoints, only the first list was filtered. Both are filtered now. From mirijanristic's fork.
+ Bare Shorts tiles, live videos and grids directly in search results were not filtered, and items in expanded shelves were never filtered. They now go through the same rules as shelf items. From mirijanristic's fork.
+ A shelf that arrived empty (to be filled later) was removed. Only shelves the filter emptied are removed now. From mirijanristic's fork.
+ Reduce Telemetry & Tracking and the other filters the panel greys out while Ad Blocking is off still ran. They now do nothing until Ad Blocking is on, and the telemetry check looks only at the request path. From mirijanristic's fork.
+ The Top Live Games / "Most Relevant" title match ignores case and spaces now. Titles in other UI languages are still not matched (NicholasBly/youtube-webos#101).

### Thumbnails (Max Thumbnail Quality)

+ A slow or failed thumbnail check was saved as "no HD thumbnail", so the video stayed at low quality in every later session, and in Fast mode a sharp thumbnail was even swapped for a blurry one. A failed check is retried in the next session now, and Fast keeps the thumbnail it drew. The thumbnail cache is cleared once after the update. From mirijanristic's fork.
+ Some videos were dropped from the cache too early and then never checked again that session, and sharper thumbnails could take a long time to appear. The cache keeps them now, checks start right away, and the newest thumbnails on screen go first. From mirijanristic's fork.
+ Some responses only had part of their thumbnails upgraded, and live chat and comment updates were scanned every few seconds during streams. All thumbnails are upgraded, and chat and comments are skipped. From mirijanristic's fork.

### Remote, playback and settings panel

+ The settings panel moves between options by where they sit on screen, without the spatial-navigation polyfill, so both packages are about 16 KiB lighter. The SponsorBlock on/off switch can be reached with Up/Down again, and Down from the Player tab no longer skips "Force Max Quality". From mirijanristic's fork.
+ Settings panel: moving along the tabs with Left/Right only moved a frame, and the page changed only on OK, so two tabs looked selected and Down led into the old page. The tab under the focus now opens right away.
+ Holding a key that has a shortcut passed the key on to YouTube (a held digit jumped the video to a percentage). It no longer does, and holding Fast Forward or Rewind keeps seeking. From mirijanristic's fork.
+ A burst of seek presses that changed direction (for example +5, +5, -5) dropped the presses not yet applied. It moves by the right total now. From mirijanristic's fork.
+ Holding Back to close the settings also took YouTube back a page, and a digit key bound to Open/Close Settings did nothing while a checkbox was selected. Both are fixed. From mirijanristic's fork.
+ If no key opens the settings any more after you change the shortcuts, Green is bound to it again when the panel closes, with a notification, and the startup hint names the key actually bound. From mirijanristic's fork.
+ Pausing a Short left the player controls and the clock hidden. They come back now. From mirijanristic's fork.
+ The screensaver fix lost the video when YouTube swapped the player between videos or loaded it late. It follows the new one now. From mirijanristic's fork.
+ Force Max Quality: turning it off from the home screen kept the forced quality, and a slowly loading player was never found. Both are fixed. From mirijanristic's fork.
+ Return YouTube Dislike: Enter in the description panel acted on the wrong item after YouTube updated the panel. It acts on the selected item now. From mirijanristic's fork.
+ Return YouTube Dislike: when a dislike request ended after a newer one had started, it dropped the newer request's cancel handle, and on webOS 3/4 a late answer could still be written after the video was left. Each request now only touches its own state.

### Older and newer TVs

+ webOS 3/4: the focused row of the settings panel was not highlighted (the cycle rows fell back to blue). It is highlighted again, in the Fox theme too. From mirijanristic's fork.
+ webOS 3: "Video shelf opacity" in OLED-Care Mode did nothing. It works now. From mirijanristic's fork.
+ webOS 3/4: emoji with skin tones, flags, families and keycaps fell apart or were not drawn, links and timestamps after an emoji pointed too early, and emoji on the Shorts page showed as boxes. Whole emoji sequences are wrapped now, offsets move with them, and responses without emoji skip the work. From mirijanristic's fork and NicholasBly/youtube-webos#74.
+ webOS 22+: channel names and titles written in "fancy" Unicode letters showed as empty boxes. They show as plain readable letters now (NicholasBly/youtube-webos#122).

## Other

+ Homebrew Channel: the webOS 22+ package was listed under a different app id, so a webOS 22+ TV was offered the legacy package as its update. There are now two repository links, `repo.json` (legacy, any TV) and `repo-webos22.json` (webOS 22+), both with the real app id (NicholasBly/youtube-webos#144).
+ Build: `npm ci` runs without deprecation or install-script warnings, the CI uploads the built package, and the GitHub Actions run on Node 24.

## [0.8.5] - 2026/10/11

Fixes and features collected from the other forks of youtube-webos (webosbrew upstream and the NicholasBly fork network), ported onto this codebase. Ships both packages: `_webOS22+.ipk` for webOS 22 and newer, and the legacy `.ipk` for webOS 3-6.

## Added

+ **Auto-Translate Subtitles** (Video Player): pick a language (Hungarian, English, German, Serbian, Turkish and about 30 more). It is pinned to the top of the TV's Auto-translate menu, and on videos with no track in that language a ready-made track named after the language, such as "Magyar (auto-translated)", is added. The TV client only gets about 16 translation languages where the web client gets about 125; the server translates any of them. Based on the forks of DavidVodus, relianceai and ZUI-WebOS.
+ **Yellow button can be bound** on the Shortcuts page. It defaults to None, so YouTube's own search binding keeps working until you claim it. The key listener moved to window capture so it runs before YouTube's handler. From garbsclassic's fork.
+ **Sleep Timer** shortcut action: each press steps through 15/30/60/90/120 min and then off; when it runs out the video is paused. Idea from MickLesk's fork.
+ **Magic Remote: Scroll Wheel Seeks on Progress Bar** (Video Player, off by default): while the progress bar is focused, each wheel notch seeks 10s. From jesvijonathan's fork.
+ **Block webOS Cast Service** toggle (webOS 25 only). From trigrab's fork.
+ **Auto Login: always ask who is watching**: turn off "Auto Login" to get the account picker on every launch while the other nag-screen bypasses stay on. From foxi69's pull request NicholasBly/youtube-webos#191.
+ **Toggle Audio-Only Mode** shortcut action: hides the picture and keeps the sound, which suits music on OLED panels. It switches off when you leave the watch page. From jesvijonathan's fork via anikettuli's pull request NicholasBly/youtube-webos#146.
+ **Fox theme and fox logo**: the settings panel has a new orange Fox theme, which is now the default, and a fox-head logo in place of the upstream one. The logo is recoloured for the Blue, Red and OLED looks. Pick a theme with **UI Theme** on the Interface tab, or click the logo to cycle Fox, Blue and Red. Installs that had the old blue default switch to Fox once.
+ **SponsorBlock: Periodically Check for New Segments** (on by default). Segments are often submitted after a video is uploaded. While a video plays, it is checked again every 15 minutes, or with a 5/10/20/30 minute back-off while it has no segments or the servers fail. A check that comes due during a pause runs on resume. New segments show up on the bar and are skipped without reopening the video, and "Skip Segments Once" remembers what it already skipped. From Yasich217's fork.

## Fixes

+ AdBlock: `isInlinePlaybackNoAd` is now set on a copy of the request instead of in place. YouTube's "property locker" and frozen request bodies made the old write fail silently, which brought back the SABR backoff that stalls playback a few seconds in. From webosbrew upstream and marceldenzer's fork.
+ Cast: the webOS Cast service is no longer blocked when the app was started by a cast (DIAL / Cast Connect) launch, so casting to the TV works again. From trigrab's fork.
+ SponsorBlock: "Non-Music Section" segments were never fetched because the request used the wrong category name (`musicofftopic` instead of `music_offtopic`). From mirijanristic's fork.
+ SponsorBlock: "Allow segments that mute audio" did nothing. Segments marked `mute` now mute the audio while you are inside them, and your own mute state comes back afterwards.
+ SponsorBlock: when both servers fail, the request is retried after 2s and 4s. A 404 counts as "no segments" and is not retried, and malformed API entries are dropped.
+ Settings panel: the old Main tab grew taller than a 1080p screen and its bottom rows could not be reached. It is now split into **Filters**, **Player** and **Interface** tabs, six tabs in all. A page that is still too tall scrolls instead of being cut off.
+ Settings panel: a setting whose name wraps to two lines in the two-column Filters section ("Remove "Most Relevant" Shelf") no longer hangs its second line to the left of the first.
+ The "Press [GREEN] to open the settings" hint at startup showed a fixed 2s after launch for 3s, so on a TV still showing the splash or the account picker it was never seen. It now waits until YouTube shows a real page, and stays up for 6s.
+ Settings panel: the remote's Back button closes it.
+ Shortcuts: a seek bound to a colour button no longer jumps twice. Keys the mod synthesises (the screensaver keep-alive and the play/pause Back) can no longer trigger a binding.
+ OLED black overlay: notifications show above it again, and the clock is hidden under it.
+ Return YouTube Dislike: a count just under a million showed as "1000k".
+ Force Video Codec: an unknown stored value no longer refuses every video codec.
+ Force Max Quality: the stored 4320p record is renewed 30 days before it expires, so the option no longer stops working after a year. Turning the option off removes the record, so YouTube picks the quality itself again.
+ webOS 2026+ TVs were detected as a simulator, which also switched off the webOS 25 fixes. From garbsclassic's and mirijanristic's forks.
+ Turning off Ad Blocking at runtime also removed the JSON.parse hooks installed after it, such as Force Video Codec.
+ Legacy (webOS 3-6): the fetch hook (Tracking Block) failed because `EventTarget` cannot be constructed before Chrome 64. Polyfills now load before whatwg-fetch, so a URLSearchParams body is no longer sent as "[object Object]".

## [0.8.4] - 2026/09/29

## Added
### SponsorBlock

+ Added "Show time with skips removed" toggle. Puts the video time in parenthesis including your auto skipped segments to show an accurate video duration

<img width="138" height="81" alt="webOS_TV_25_Simulator_1 4 3_0TEyp1NkYO" src="https://github.com/user-attachments/assets/d4f8420e-ef08-4a11-b8cc-e8b87a82246e" />

+ Added "Show an icon when a video is entirely an advertisement" toggle. On SponsorBlock desktop, it shows as a banner in the video title and tells you when the entire video has been labeled as "Sponsor", "Self Promo", or "Exclusive Access". Only shown in the video's title on video pages and not on the home screen - would be too much to query SponsorBlock API for hundreds of videos and inject them while scrolling.

<img width="648" height="152" alt="webOS_TV_25_Simulator_1 4 3_clVxiXuxhO" src="https://github.com/user-attachments/assets/242bd0d6-9720-4db7-ab26-bb907cf7d87e" />

## Performance Improvements

+ Spatial Navigation Polyfill performance improvements for legacy build (webOS 3-6)

## Changes

+ "Toggle OLED Care Mode" renamed to "Toggle OLED Black Overlay" to better differentiate from OLED Care Mode, which blacks out a lot of elements for OLED TVs

## Fixes
+ Add patch to fix https://github.com/NicholasBly/youtube-webos/issues/188 caused by a YouTube update.
+ Patch also fixes scrolling in some Description panels caused by button objects - https://github.com/NicholasBly/youtube-webos/issues/154

## [0.8.3] - 2026/08/30

### New Features

+ "Max Thumbnail Quality": Pick between "Fast" and "Original":
Fast: Forces the JSON response to replace all thumbnails with maxres before the video tiles load. Works for ~95% of thumbnails, but the other ~5% will show an empty gray thumbnail temporarily until a DOM pass sweeps by and fixes it. Improves scrolling performance at the cost of short-term accuracy
Original: loads all thumbnails normally in hqdefault resolution, and then upgrades them to maxres if available. No gray boxes, but is computationally more expensive, and represents the original Max Thumbnail Quality strategy

+ "Hide YouTube Logo": Now gives you the option to use the default logo, premium logo, or hidden

+ Filter "Live" videos from your feed, including the "Live" tab on the left-side navigation panel https://github.com/NicholasBly/youtube-webos/issues/155

+ "Remove Shorts (Global)": Now filters out the "Shorts" tab on the left-side navigation panel https://github.com/NicholasBly/youtube-webos/issues/168

+ "Force Video Codec" - Auto, AV1, Avoid AV1, AVC, VP9, HEVC - https://github.com/NicholasBly/youtube-webos/issues/147

### Fixes

+ Build optimizations (removed unnecessary packages) | 111kb → 83kb for the modern .ipk, and 190kb → 104kb for the legacy .ipk
+ + Removed packages: core-js-pure, @babel/runtime-corejs3, regenerator-runtime, babel-plugin-polyfill-corejs3 and babel-plugin-polyfill-regenerator

+ webOS 3/4 optimizations to twemoji

+ Fixed RYD displaying a value of 0 in the description panel https://github.com/NicholasBly/youtube-webos/issues/164

+ Fixed RYD count showing an uppercase K or M for thousand/million (matches YouTube's lowercase k/m in the like count)

+ Fixed video description panel navigation https://github.com/NicholasBly/youtube-webos/issues/160

+ Updated HTML selector to fix Play/Pause shortcut https://github.com/NicholasBly/youtube-webos/issues/169

+ Fixed AdBlock engine and twemoji fix being dependent on one another (disabling adblock disabled emoji fix)

### Performance

+ JSON Filtering Engine: 60% more efficient with every filtering option enabled. Improved memory management and removed redundant passes over the JSON response

+ Max Thumbnail Quality - Fast: Now operates on the JSON filtering engine, eliminating a heavy MutationObserver on every browse page working to replace LQ thumbnails. Thumbnails are upgraded before the page ever sees the original, so scrolling/navigation should now be lag-free. Cuts network requests by half

+ Spatial Navigation: Huge performance uplift in navigation for the legacy build (webOS 3-6). Layout and style reads cut by 80-97% in the green button UI (settings panel) by building a cache. Opening the settings panel will first render the main page you're looking at, and then the remaining three pages, enabling a more responsive UI

### Changes

+ Merge PR - https://github.com/NicholasBly/youtube-webos/pull/171

Auto Login: now renamed to "Bypass Nag Screens"

+ Added support for new premium upsell screens: yt.leanback.default::promo-coupon-shown-timestamp and yt.leanback.default::promo-coupon-shown-times

+ Green button UI: fixed spacing on the first page to be uniform across entries

+ Reduce Telemetry & Tracking: Added new paths: /pagead/ (widened from /pagead/viewthroughconversion/), and /eligibility_check)

### Full List of Changes

https://github.com/NicholasBly/youtube-webos/discussions/161

## [0.8.2] - 2026/08/12

## Fixes

### General
+ Check current visibility of controls before sending back button - https://github.com/NicholasBly/youtube-webos/issues/159
+ Fixed player state events relying on the Force Max Quality setting (clock and SponsorBlock overlay missed visibility updates)
+ Fixed seek-burst notifications not updating their text when the same message was already on screen
+ Optimized some files not using shared helpers, enabling less resource/object usage
+ Twemoji 16.0.1 is used for emoji fix on webOS 3/4, but version 17.0.2 is imported in package.json. Matched both to 16.0.1

### SponsorBlock
+ Fixed manual skip segments causing notification buildup - https://github.com/NicholasBly/youtube-webos/issues/151
+ Additional fixes to the skip logic — https://github.com/NicholasBly/youtube-webos/issues/141
  + Race condition: a same-position or backwards seek could leave `isSkipping` stuck `true` until manually seeking again.
  + Race condition: the `yt-player-state-change` "playing" event could fire while `video.paused` was still `true`, so the `timeupdate` listener would fail to re-attach and segments would stop getting skipped for the rest of the video
+ Fixed sponsorblock colored overlays sometimes disappearing and not reattaching after exiting a sponsorblock segment
+ Fixed SponsorBlock colored segment overlay not functioning properly if the video was restarted from the endscreen

### ui.js / SponsorBlock-UI.js
+ Fixed a typo in ui.js - window.sponsorblock?.buildOverlay() -> window.sponsorblock?.drawOverlay()
+ UI.js, SponsorBlock-UI.js: Load icons locally

### Babel
+ Reverted targets: {} so that it properly reads the .browserslistrc file

### index.ts
+ Fixed resolveCommand allocating an array on every call

### adblock.js
+ Converted RESPONSE_NEEDLE_RE to a simple data.x check as it eliminates a regex scan when the data is already parsed at this point
+ Fixed some listener removals

### utils.js
+ handleLaunch uses a string prefix match for the YouTube URL, which is unsafe, as https://www.youtube.com.attacker.example/x can pass this check

### CustomEventTarget
+ Removed unused code

### return-dislike.js
+ Removed dummy.com placeholder domain

## Changes

### General
+ (Debugging) Moved console log for "Resolving" to debug flag, preventing pile up of console logs
+ Consolidated all small polyfills into polyfills.js - previously some overlap between userScript.js, utils.js, ui.js, and SponsorBlock.js.
+ Removed ~350 lines of dead and duplicated code. Shared helpers for element lookups, caching and polyfills now live in one place instead of being reimplemented per file

### SponsorBlock
+ Moved sponsorblock colored segment overlays to a sibling of the progress bar, preventing the app from constantly removing the css rules and redrawing

### json-stringify.js
+ Use a breadth-first search with max depth of 6
+ Remove deep cloning (structuredClone) in favor of Boolean mutation (NoAd false to true)
+ Remove fallback clone method which can corrupt non-serializable data. New version operates on the original object itself, so it doesn't require a clone

## Optimizations

### SponsorBlock.js
+ Reduced MutationObserver coverage. Replaced the single attributes + subtree: true observer with two narrower observers: a childList-only subtree observer (detects the progress bar being destroyed/recreated) and an attribute observer pinned directly to the tracked bar element. Eliminates per-animation-frame mutation callbacks caused by YouTube's own style writes on playhead/buffer descendants.
+ Eliminated redundant reflows in overlay positioning (_syncOverlayPosition) when nothing changed.
+ Build segment description strings (toFixed) only when a skipchain is identified instead of anticipating the next skip to be a chainskip (also on every seeked event).
+ SponsorBlock binds to the video as soon as it appears instead of polling for it, so segments are ready sooner
+ Compile constant arrays for 'categories' and 'actionTypes' once globally instead of on every video load
+ Convert div.style.backgroundColor, div.style.width, div.style.top to div.style.cssText
+ executeChainSkip: break loop whenever we find the next segment past the current time instead of looping through the entire array

### Return YouTube Dislike
+ Return Dislike no longer polls in the background for the entire video. It now checks for ~10 seconds after load and when you interact with the panel, then goes idle - noticeably less CPU during playback on older TVs

### Shorts Screensaver
+ Fixed a slow memory leak in the Shorts screensaver keep-alive that grew for as long as Shorts stayed open

### ui.js
+ Shortcut buttons respond faster - a redundant full-page element search was running on every keypress
+ Refactor play/pause logic to eliminate unnecessary code execution
+ Event hander: move input/text area fast-fail check towards the top of the function to eliminate unnecessary code from running
+ Skip Chapter: Eliminate double looping of chapter calculation
+ Toggle comments: Replace || operator with a comma to do one query selector DOM pass instead of two
+ Eliminate redundant traversals in green button menu logic

## Added

### buffer-limit.js
+ Testing fix for https://github.com/NicholasBly/youtube-webos/issues/157 where memory on older TVs is very scarce
+ Added buffer-limit.js to src/hooks
+ Caps video buffer playback to 30 seconds on webOS 3 and webOS 4 by trimming playback range behind playhead
+ Omitted buffer-limit.js from modern build

### Thumbnail Quality
+ Added support for Max Thumbnail Quality on search pages

## [0.8.1] - 2026/07/20

## Fixes

+ Fix/mitigate "QR Code" video playback issue. Still needs more testing. Implemented json-stringify.ts from webosbrew - https://github.com/NicholasBly/youtube-webos/issues/143

+ Fixed webOS 6 Description panel bug. Highlighting the Description button and pressing enter wouldn't inject RYD/Navigation fix. Switched RYD observer from zylon-provider-7 to zylon-provider-6 which is where the description panel lives - https://github.com/NicholasBly/youtube-webos/issues/136

+ Removed segment skip sleep timer logic - https://github.com/NicholasBly/youtube-webos/issues/141
(If videos buffer/frame skip, the timer becomes out of sync, causing some segments not to be skipped properly)
RequestAnimationFrame still waits until a second before skipping to perform frame-perfect skips

### AdBlock

+ Reduce tracking and telemetry: requests are now asynchronously aborted to correctly trigger event listeners, preventing memory leaks and retry backlogs

### SponsorBlock

+ Fixed segment overlays not dynamically redrawing when modifying segment colors mid-video (added color config keys to the change listener and lastOverlayHash)

## Changes

+ Add css rule to change some buttons to rounded corners - https://github.com/NicholasBly/youtube-webos/issues/130

## Optimizations

### AdBlock

+ Merged stripTrackingParams and findAndProcessText into a single combined tree traversal, preventing double or triple recursive walks over large JSON responses

### Thumbnail Quality

+ Optimized image preloading

### SponsorBlock

+ Cached getComputedStyle and getBoundingClientRect reads for the progress bar anchor to prevent forced synchronous style recalculations every 500ms during handleTimeUpdate (after skipping a SponsorBlock segment)

+ Pre-compute segment category string names when building segments instead of during playback. Removes unnecessary string lookups during skips

+ Switched visibility checks to use a MutationObserver on the zylon-hidden class instead of polling opacity via computed style

### Return Dislike

+ Replaced observeBodyForPanel mutationObserver with 500ms polling interval, massively reducing CPU cycles during video playback

## [0.8.0] - 2026/05/21

## Summary

Codebase-wide audit pass focused on **webOS 3 performance**, correctness bugs, and code-quality cleanup. Settings panel reliability, SponsorBlock UI labels, and overall CPU usage on older TVs all improved.

## Optimizations

### AdBlock
+ JSON.parse hook: combined three `.includes()` content scans into a single regex pass. Saves ~2 full-string scans per API response
+ Replaced per-request `configGetAll()` allocation with a live config snapshot reference. Filter flags (`anyFilterEnabled`, `cfgNeedsContentFiltering`) are now precomputed via config change listeners instead of recalculating 8 booleans per request
+ Added a top-level `anyFilterEnabled` fast-path — if every filter is off, the hook bails immediately with no further work

### SponsorBlock
+ Overlay position sync in `handleTimeUpdate()` throttled to 500ms (timeupdate fires ~4Hz and the viewport rarely changes — old code did 2 forced layouts per frame on webOS 3)
+ Added window resize listener that forces immediate overlay re-sync, bypassing the throttle so layout changes still snap into place
+ Init guard relaxed from `readyState === 'complete'` to `readyState !== 'loading'` — SponsorBlock now starts as soon as the document is interactive instead of waiting for full load on slow boots

### Return YouTube Dislike
+ Body MutationObserver no longer watches `attributes` (childList/subtree only). Body attribute mutations fire constantly during focus animations — we only care about panel adds/removes

### Screensaver Fix
+ Style mutation handler is now coalesced into a single `requestAnimationFrame` per burst. Multiple style mutations in the same tick collapse into one DOM write instead of N separate reflows

### Thumbnail Quality
+ IntersectionObserver polyfill poll interval raised from 300ms to 600ms on webOS 3. Halves the per-tile `getBoundingClientRect()` reflow cost on populated grids with no perceptible change to upgrade timing

### Utils.js
+ Body class MutationObserver now skips mutations that don't touch a `WEB_PAGE_TYPE_*` class. YouTube flips body classes constantly for focus/animation state — we only care when the actual page type changes

### UI.js
+ `initGlobalStyles()` rewritten with static CSS and body-class toggles (`ytaf-hide-logo`, `ytaf-fix-titles`, `ytaf-remove-borders`) instead of rebuilding `<style>.textContent` on every config change. Toggling any of these no longer forces a full stylesheet reparse

### Config.js
+ localStorage writes now debounced 200ms. Color picker drags and other rapid-input paths were stringifying the entire ~50-key config object on every event. A `beforeunload`/`pagehide` flush guarantees the final value is persisted

## Changes

### Code Structure
+ Extracted `showNotification` and notification container management into a new `notifications.js` module. SponsorBlock and Video Quality now import from it directly, reducing the boot-time dependency footprint
+ `userScript.js` now explicitly imports `ui.js` (previously it was loaded transitively through SponsorBlock — moving the import makes the boot graph explicit)
+ Standardized `HAS_ABORT_CONTROLLER` feature-detect constant across `sponsorblock.js` and `return-dislike.js`

### Utils.js
+ Exported `invalidateGuestModeCache()` so Guest Mode detection can be refreshed when identity changes between sessions

## Fixes

### Options Panel
+ Fixed `ReferenceError` thrown when the settings panel tried to fall back to a focus path that referenced an undefined variable. Opening the panel cold no longer risks throwing
+ Fixed shortcut keys pressed while the panel is open corrupting the global debounce timer. The panel-open check now runs before the debounce state mutates, so closing the panel doesn't leave shortcuts stuck for ~100ms

### SponsorBlock
+ Fixed `TypeError` in `executeChainSkip()` when retry cleanup ran after a destroyed video instance was already cleared (rapid navigation race)

### SponsorBlock UI
+ Fixed segment list category keys — `musicofftopic` and `hook` rows now show the correct color and label (previously fell through to gray with raw category text)
+ Removed dead `poi` key alias that never matched what the API returns

### Auto Login
+ Guest Mode cache is now invalidated on `webOSRelaunch` via `resetActiveBypass()`. Signing in/out between launches will be reflected correctly in the panel layout and bypass logic

### AdBlock
+ `cachedWebOSVersion` is now initialized at module load via `getWebOSVersion()` rather than lazily inside `initAdblock()`. Removes a subtle ordering ambiguity around the legacy-emoji-fix gating

## [0.7.9] - 2026/05/15

## Fixes

Fixed app scaling issue

## [0.7.8] - 2026/05/15

## Fixes

Fixed shadowed overlay appearing when using play/pause shortcut - https://github.com/NicholasBly/youtube-webos/issues/123

## [0.7.7] - 2026/05/13

## Added

### UI Tweaks / Video Player
+ Added "Liquid Glass UI" toggle in UI Tweaks to replicate the default YouTube app's UI by removing black borders
+ Added liquid glass design to the video player UI, including the "Up Next" label and "Repeat" button
+ Added shadow rules to video player UI (from webosbrew)

### AdBlock
+ Add filtering for "Most relevant" shelf - https://github.com/NicholasBly/youtube-webos/issues/101

### Thumbnail Quality
+ Upgrade thumbnail quality on the background image of playlists - https://github.com/NicholasBly/youtube-webos/issues/112

## Changes

### General
+ Updated appinfo.json from the latest LG Content Store YouTube app (replaced useragent string with the newest string, added missing splashscreen images, and added missing config settings)

### OLED-Care Mode
+ Replace background image of playlist with a pure black screen - https://github.com/NicholasBly/youtube-webos/issues/112

## Optimizations

### Performance
+ Implemented performance improvements to the max thumbnail quality and adblock engines
+ Reduced recursion depths to prevent CPU stalls at startup

## Fixes

### AdBlock
+ Move adblock import up higher to improve/fix filtering on initial app load - https://github.com/NicholasBly/youtube-webos/issues/105

### SponsorBlock
+ Fix SponsorBlock segment chain skip ignoring manual skip segments - https://github.com/NicholasBly/youtube-webos/issues/120

### Thumbnail Quality
+ Fix pop-in effect on max thumbnail quality
+ Fix thumbnails sometimes not loading or showing a generic grey thumbnail
+ Fix thumbnails not being upgraded immediately - https://github.com/NicholasBly/youtube-webos/issues/111

### General
+ Fix language switching (from webosbrew#316)
+ Fix "Hide YouTube Logo" not working on some webOS versions

## [0.7.6] - 2026/04/15

## Changes

### AdBlock
+ Hide Endcards: Now filtered out during json adblock filtering engine - fixes ghost elements that are selectable while hidden

### General
+ Updated oled black theme in description panel (YouTube UI update)

## Optimizations

### Thumbnail Quality
+ Implemented improvements to max thumbnail quality for navigation performance issues - https://github.com/NicholasBly/youtube-webos/issues/85

## Fixes

### AdBlock
+ Remove filtering ClickTrackingParams - fixes unclickable endcards - https://github.com/NicholasBly/youtube-webos/issues/96

### SponsorBlock
+ Fix sponsorblock segments on progress bar for webOS3 - https://github.com/NicholasBly/youtube-webos/issues/68
+ Remove audio mute/unmute to fix bug - https://github.com/NicholasBly/youtube-webos/issues/92

### Return YouTube Dislike
+ Updated observer from zylon-provider-6 to zylon-provider-7

## [0.7.5] 2026/04/11

## Fixes

Remove video time label pure black oled theme (changes red Live tag to pure black) - https://github.com/NicholasBly/youtube-webos/issues/77
Fixed SponsorBlock segment overlays on progress bar for non-chaptered videos - https://github.com/NicholasBly/youtube-webos/issues/68
Fixed auto mute bug - https://github.com/NicholasBly/youtube-webos/issues/71

## [0.7.4] - 2026/03/12

## Added
+ Added "Reduce Telemetry & Tracking"
+ Strips "trackingParams" and "clickTrackingParams" from every JSON request
+ Hooks Fetch/XHR to filter out outgoing network requests to:
/youtubei/v1/log_event
/ptracking
/api/stats/atr
/api/stats/qoe
/pagead/viewthroughconversion
Note: watchtime stats are not filtered as that would likely affect your playback history

## AdBlock
+ Clean out player attestation challenge and ad break heartbeat keys when filtering out ads

## Fixes
+ Fixed inability to type numbers with a keyboard into the YouTube search bar
+ Fixed SponsorBlock segments not appearing on non-chapter video's progress bars - https://github.com/NicholasBly/youtube-webos/issues/68

## General / Optimizations

+ Consolidated UI.js UI component generation
+ Centralized config caching across config.js, sponsorblock.js, and adblock.js
+ Removed unused packages - jiti, baseline-browser-mapping
+ Converted some constants to sets for O(1) lookups

## Thumbnail Quality
+ Removed intersection observer and scroll observer for legacy webOS
+ Thumbnails are now queued from the order they appear via requestQueue Set
+ Added qualityCache map to store videoID and the max quality for that video, so if the thumbnail gets destroyed/removed we can check the cache later for faster lookup

## Performance & Memory Optimizations (webOS)

### Event Bus Integration (sponsorblock.js, watch.js)
+ New yt-player-state-change custom event: created a single event dispatcher inside video-quality.js to synchronize video elements/queries across SponsorBlock and watch (clock UI)

### Garbage Collection — O(1) (thumbnail-quality.js, emoji-font.js)
+ Cache Clearing Enhancements 

### Smart UI Pausing (thumbnail-quality.js, emoji-font.js)
+ Thumbnail quality and emoji replacement logic now pauses when not actively viewing the home / video page

### Scoped Mutation Observers (thumbnail-quality.js)
+ Split the global observer into two lightweight ones — a structural observer for new elements, and a targeted style observer scoped strictly to individual thumbnail nodes

### O(1) Selector Caching (ui.js)
+ Cache successful selector for shortcut elements

### Document Tag Filtering (emoji-font.js)
+ Added ALLOWED_EMOJI_TAGS Set to skip unnecessary emoji replacement

## OLED-Care Mode
+ Updated Video Time Label to pure black from #060606

## Config UI
+ Updated Config UI to use page tabs at the top
+ Fixed navigation logic to ensure proper navigation functionality between tabs/pages/elements

## Thumbnail Quality
+ Use fetch request to identify max thumbnail quality before downloading anything to save network resources
+ Use requestAnimationFrame for DOM writes
+ Use getElementsByTagName instead of querySelectorAll
+ Other optimizations to reduce CPU cycles

## UI.js
+ Reduce file sizes of NB Logo and SponsorBlock logo

## [0.7.3] - 2026/02/27

## New Features
+ Added "Reload Page" shortcut -> performs a soft reload, the same as pressing the "Refresh" button at the bottom of the page. Only works on the home screen - https://github.com/NicholasBly/youtube-webos/issues/59

+ Added "Force Previews" -> On startup, ensures this setting is enabled/disabled to your preference. "Disabled", "Force On", and "Force Off" will be selectable options, "Disabled" by default. Will force the key to enabled/disabled on startup

+ Added "Emoji + Character Fix" option to config UI for WebOS 3 and 4. Enables emoji support and support for additional mathematical characters. Applies to video titles on the home screen, video titles during playback, description panel, comments, and full description. Zero-width space characters are also filtered out
- Processed strings are cached to eliminate pop-in effect
- Several optimizations and improvements to emoji replacement logic
- Twemoji updated to 16.0.1 from 15.1.0

## Bug Fixes
+ Fixed Arabic characters - https://github.com/NicholasBly/youtube-webos/issues/56
+ Fixed shorts shelf appearing in Subscriptions tab - https://github.com/NicholasBly/youtube-webos/issues/58
+ Fixed back button on home screen causing auto login to kick in, preventing app closure
+ Auto Login: Reset recurring actions to Date.now when disabling Auto Login (Removes 7 day login screen nag delay) - https://github.com/NicholasBly/youtube-webos/issues/57

## AdBlock

### Optimizations

Smoother UI Performance: Improved CPU/memory usage/garbage colection when targeting Shorts and Top live games shelves. We don't need to run .toLowerCase(), which can create dozens of new string objects, to identify the shelf title when we know exactly what it looks like in the JSON

Extracted array-looping logic for continuation items into a shared processActions() utility, removing duplicate logic blocks between schema matches and fallback scenarios

Faster filtering if using fallback filtering logic: Replaced multiple deep-search passes with a single sweep that can target multiple elements. The filter can now locate and remove multiple items in large data chunks much faster

### Fixes - Fallback logic
Note: The fallback option is a more expensive way to recursively filter, this kicks in if YouTube updates their JSON object paths as a way to keep functionality after an update
+ Fixed "Sign in for better recommendations" button removal on continuation paths
+ Fixed Shorts sponsored ads

## Spatial Navigation

Added spatial-navigation.modern.js
+ A version of spatial navigation for the modern build (webOS 22+ and ES6+)
+ Strips out the unnecessary polyfills
+ Webpack selects the correct spatial navigation file when building the .ipk per legacy/modern build
+ Lowered file size on modern build

### Optimizations

+ Several optimizations for spatial-navigation.modern.js (O(1))
+ Improved scrolling performance
+ Cached screen resolution and getComputedStyle for performance

## Watch.js
+ Cache dom elements for updateVisibility()

## Utils.js
+ updatePageState() - check mutation's old value before updating page state. Reduces unnecessary DOM evaluations and event dispatches on irrelevant body class changes

## [0.7.2] - 2026/02/18

## Summary
1. Emoji / Characters / Symbols support for legacy webOS versions
2. Auto login - bypass login screen when opening YouTube app via SSH/SSAP
3. Fast Forward / Rewind Shortcut improvements
4. Bug Fixes, optimizations, and other improvements

## Added

### Emoji / Characters / Symbols Fix for legacy webOS
+ Implemented emojis into YouTube app via twemoji for legacy webOS - https://github.com/NicholasBly/youtube-webos/issues/42
+ Implemented fix for mathematical symbols/characters
+ Text/emoji fixes only run on webOS 3 - 5 and is excluded from modern build
+ Removed font-fix.css and applied new rules injected via style ID legacy-webos-font-fix in emoji-font.ts

### General
+ Add vertical wrap-around navigation in config UI - https://github.com/NicholasBly/youtube-webos/discussions/50

## Fixes

### Launching App with Video - Auto Login
+ Handle sending URLs to TV via luna/ssap - https://github.com/NicholasBly/youtube-webos/issues/52
+ Bypasses login screen in guest mode and normal mode - checks whether you are in guest mode or logged in to properly select the right login screen element
+ Hides login screen until it is successfully bypassed, allowing clean load right into video

### SponsorBlock
+ Fixed SponsorBlock segments not appearing on progress bar for 5 seconds on video load if Return YouTube Dislike was disabled
+ Fixed segment sleep timer continuing if video was paused (timer now syncs with YouTube play/pause events to track time)

### General
+ Fix first config menu open key press sometimes not working on fresh app load
+ Changed "Upgrade Thumbnail Quality" to "Max Thumbnail Quality" text in config UI
+ Exclude Google Cast Block from running on webOS 25 simulator
+ Resolved "This document requires TrustedHTML assignment" error + crash

## Changes

### Shortcuts
+ Fast Forward / Rewind Burst: Only set video time after 200ms, so quick key presses don't trigger video seek events multiple times, causing lag

## Optimizations

### video-quality.js

CPU Hot Path Optimization (handleStateChange):
+ Config Caching: Replaced the expensive configRead call in every state change with a cached _shouldForce boolean that updates via listener
+ Static Constants: Moved WebOSVersion() check to a top-level constant IS_WEBOS_25 to avoid function call overhead on every check
+ Execution Guard: Added a kickstartInProgress guard to ensurePlaybackStarts to prevent multiple concurrent recursive loops/promises from spawning during rapid state changes

Memory & Allocation:
+ Object Reuse: Cached the localStorage qualityObj structure to reduce garbage collection pressure
+ Reduced Parsing: Optimized setLocalStorageQuality to avoid unnecessary JSON parsing if the cache is already valid

Algorithmic Improvements:
+ Fail-Fast Logic: Reordered checks in hot functions to exit immediately (e.g., checking isDestroyed or !_shouldForce before doing any work)
+ Event Loop Efficiency: Used requestAnimationFrame for DOM updates to align with the browser's refresh rate and prevent layout thrashing

Code Updates:
+ Combined variable declarations
+ Utilized short-circuit evaluation for logging (DEBUG && console.log) to prevent argument evaluation in production

### adblock.js
+ Small code optimizations and redundant code removal

### auto-login.js
+ O(1) Operations: Replaced multiple sequential if checks with a constant-time array iteration over predefined keys. This scales better and improves cache locality
+ Dead Code Removal: Removed the enable logic inside disableWhosWatching since it's never called
+ Performance: Replaced Date object instantiation and manipulation (which involves overhead) with direct integer arithmetic using Date.now()
+ Code Reduction: Reduced lines by ~50% while maintaining readability and original functionality
+ Consistency: Standardized variable naming and error handling

### SponsorBlock
+ After no segments are found on the server, run destroy() to clean up SponsorBlock so no observers are running unnecessarily
+ Tighten sleep timer thresholds (5s -> 3s before segment and 2s -> 1s buffer)
+ Prioritize nextSegmentIndex instead of handleTimeUpdate to check the predicted segment index first (O(1)) before binary search (O(log N))
+ Move additional config keys to the top of the file and map them along with existing CONFIG_MAPPING
+ checkForProgressBar() -> Cache successful selector for progress bar and try that first when called
+ Remove duplicated logic in play and seeked events which is already handled in executeChainSkip
+ handleTimeUpdate() additional early exit optimization

## [0.7.1] - 2026/02/04

## Summary

This release focuses heavily on **performance, stability, and responsiveness**. The core state management system has been rewritten to consolidate expensive DOM observers and functions into a centralized `PageManager`. This significantly reduces CPU usage and provides a smoother experience, especially on older TVs.

New features include smart shortcut chaining (skip 5s, 10s, 15s... smoothly without notification spam) and a new shortcut to jump to the start of the last SponsorBlock segment. The red, green, and blue buttons on the LG remote are now apart of shortcuts and can be assigned any shortcut.

## New Features

### Shortcuts

**Smart Skip Chaining**

+ Skip Forward/Backward now moves in **5-second increments*+ (previously fixed at 15s)
+ Pressing the key multiple times will "chain" the skip distance
+ The on-screen notification now updates dynamically (e.g., "Skipping +10s", "Skipping +15s") instead of spamming multiple notifications
+ Removed debounce delay for instant responsiveness

**Skip to Last SponsorBlock Segment**

+ Added new shortcut to jump immediately to the start of the previous SponsorBlock segment in the video
+ SponsorBlock segment will be temporarily whitelisted so you can watch it without the auto skip kicking in (if "Skip Segments Once" is disabled)

+ Added red, green, and blue buttons to shortcuts
+ + If open/close config shortcut is unbound and YouTube is force closed, a startup check will ensure it is bound to green on startup

### AdBlock
+ Added guest mode filtering of "Sign in for better recommendations" button on home screen

## Optimizations

### Core System (utils.js)

**Centralized State Management**

+ Implemented `PageManager`: A single system that tracks "Watch" vs "Shorts" state for the entire app
+ Replaced multiple CPU-intensive `MutationObservers` scattered across different files with a single, efficient observer
+ Added `isWatchPage()` and `isShortsPage()` exports for O(1) instant state access
+ **Impact:*+ significantly reduces CPU and memory usage

+ Predetermine sendKey support at launch via browser compatibility check and not every time during each sendKey call
+ Cached launch params to ensure JSON.parse only happens once per session
+ Early exit optimizations

### Configuration System (config.js)

**Pure JS Callback System**

+ Replaced the old DOM-based event messaging (DocumentFragment/CustomEvent) with a lightweight Map/Set callback system
+ Eliminates the memory and CPU overhead of creating ~50 DOM nodes just to handle settings
+ **I/O Debouncing:*+ Added "dirty checking" to write operations—prevents blocking I/O and expensive JSON serialization if values haven't actually changed
+ Optimized config reads to O(1) speed

### SponsorBlock

**Smart Sleep Logic**

+ Added logic to "sleep" segment checking for (x - 2) seconds until the next segment appears
+ Stops the loop from unnecessarily checking for segments every frame when none are nearby
+ Dynamic Listeners: Automatically disconnects time listeners when the last segment is passed and reconnects if you seek back
+ **Caching:*+ `checkForProgressBar` now caches the element and only re-queries the DOM if it disconnects

### UI & Shortcuts

**Lazy Loading & Caching**

+ Config UI is now lazy-loaded (only initializes when opened)
+ **Shortcut Caching:*+ `handleShortcutAction` no longer creates ~13 objects/functions per keypress
+ Refactored hot paths to use `switch` statements for maximum JavaScript engine efficiency
+ Reduced DOM Thrashing: Passed the video element from handleShortcutAction into helper functions (performBurstSeek, playPauseLogic) to avoid querying document.querySelector('video') multiple times per keypress

### AdBlock
+ Performance: Replaced O(N) string scanning in detectResponseType with O(1) object path lookups to reduce latency on large requests
+ Memory: Refactored filterItemsOptimized to use in-place array modification, significantly reducing Garbage Collection (GC) pressure
+ Optimization: Pre-compiled all registry paths into arrays to eliminate runtime string splitting and caching
+ Cleanup: Removed pathCache and legacy text-based detection patterns

## Fixes

### Screensaver

**Shorts Support**

+ Attempted fix for screensaver activating while watching Shorts (needs further testing)
+ Implemented a "keepalive" mechanism that sends a simulated Yellow Button press every 30 seconds only when video is playing/active

**Legacy Support**

+ webOS 3: Refactored sendKey command to improve simulated key presses

### Play / Pause Shortcut

+ Improved logic: Sends the "Back" key instead of multiple "Up" presses to dismiss player controls
+ Bug Fix: Automatically blurs the active element (like the play button) before dismissing UI to prevent accidental activation on webOS 3.x
+ Fixed bug where the shortcut would close the Description Panel if it was open

### General

+ **Guest Mode:*+ Updated schema paths to fix the "Hide Sign-in Button"
+ **OLED Keepalive:*+ Enhanced `sendKey` command logic (cancelable: false) to ensure keepalive signals reach the system

## Changes

### OLED-Care Mode

+ Shorts background is now set to **Pure Black**
+ Focus ring on Shorts is set to a dimmer white to reduce screen burn-in risk

### General
+ Notifications won't appear if the previous one was the same text and is already on screen (timer will just be extended)
+ Converted remaining pixel values to viewport units in ui.css
+ Play / Pause toggle updates the existing notification if still on screen

## [0.7.0] - 2026/01/27

## New Features

### SponsorBlock
New settings available per segment type
+ Segment Types: Option of Auto Skip, Manual Skip, Show in Seek Bar, and Disable (Mimicking official SponsorBlock desktop settings)
+ Manual Skip: Shows a notification at the start of and for the duration of the segment. Press the blue button to skip the segment
+ Highlight: New options "Show in Seek Bar", "Auto Skip to Start", "Ask when video loads", and "Disable"
+ Note: You will likely need to re-adjust skip settings to your preferences after updating

Added "Skip Segments Once"
+ Only skips each segment in the video once, so that you can skip back to watch it if you want to

### AdBlock
+ Filter out "Shop" button and QR Code overlay on videos

### Shortcuts
+ Added "Save/Watch Later" and "Description" shortcuts

### Video Description Panel
+ Added full navigation hack to Description panel using LG up/down arrows
+ + Note: on the stock YouTube app, this functionality is and has been broken for a long time

## Fixes

### Return Dislike
+ Update observer from zylon-provider-3 to zylon-provider-6 (YouTube page element change)
+ Updated comments shortcut selector (YouTube page element change) - https://github.com/NicholasBly/youtube-webos/issues/39
+ Fixed selector logic not targeting comment button element on some detection methods
+ Apply description panel layout fix always regardless of Return YouTube Dislike setting

Fixed video description jumbled text if there is a button element inside it
+ Note: some descriptions are cut off at the bottom and can't be scrolled, while some videos have working scroll bars and navigation. Another YouTube bug.

+ Updated comments shortcut selector (YouTube page element changed) - https://github.com/NicholasBly/youtube-webos/issues/39
+ Fixed selector logic not targeting comment button element on some detection methods
+ Fixed cleanup of transient event listener from executeChainSkip()

### Shorts
+ Disable shortcuts for chapter skip
+ Fixed comments shortcut not working on Shorts

Fixed Toggle Subtitles shortcut pressing the subscribe button on Shorts
+ Note: This shortcut won't work on Shorts as there's no page element to enable subtitles. You have to press the three dots and then go to subtitles menu

### General
+ Live videos: toggle comments shortcut will now toggle live chat on/off if available

## UI Updates

### Config UI

+ Converted fixed pixel sizes to viewport units to resolve scaling issues across different screen sizes
+ Adjusted sizing rules to make it more compact to fix scaling/truncated options

### General

+ Video Shelf Opacity: When set at 50% or below, the black borders around text returns for better visibility
+ Multiline video titles: change rules from pixels to viewport units
+ Config UI: css performance/efficiency improvements
+ Added additional line of text on SponsorBlock settings page explaining blue button functionality

### OLED mode - pure black element additions
+ Description panel
+ "Includes Paid Promotion" label
+ Movies & TV tab header
+ "More" tab menu

### Assets
+ Update app icons - https://github.com/NicholasBly/youtube-webos/pull/43

webOS 22 version .ipk now available in Homebrew channel
+ Reminder: app is available via repo link: https://raw.githubusercontent.com/NicholasBly/youtube-webos/main/repo.json

## [0.6.9] - 2026/01/15

## Fixes

### Force Max Quality
Implemented black screen/infinite loading mitigation for webOS 25 TVs only
On webOS 25 TVs, the first video loaded while using Force Max Quality usually gets stuck on a black buffering loading screen

+ Fix: Detect webOS 25 TV -> force video to play
+ When it starts to play successfully, the player UI (controls) will be hidden and appear to load like a normal video
+ Subsequent videos for the remainder of the session are unaffected and will load normally

Additional improvements to redundant quality checks and race conditions

### Show Time in UI
+ Fix clock not appearing properly during video playback
+ Fix clock not appearing at all on webOS 3 - 5 (css style issue)
+ Hide clock when description panel is open on video
+ Code redundancy fixes + general optimizations

### Thumbnail Quality
+ Complete rewrite fixing memory leaks, performance issues, and race conditions - https://github.com/NicholasBly/youtube-webos/issues/36
+ webOS 3 legacy code fallback added for full functionality
+ Thumbnail Quality now stops upgrading thumbnails when the setting is disabled

### Shortcuts
+ Added 400ms cooldown on shortcuts to prevent accidental duplicate key presses / key spam

### Return Dislike
+ Fix race condition causing console log spam / multiple injection attempts when opening description panel

## Updates

### AdBlock
+ Filter sponsored videos/ads from Shorts

### Force Max Quality
+ When quality is upgraded, a notification will appear showing the updated quality
+ Optimized Lookups: Replaced array checks with a static Set (TARGET_QUALITIES) for O(1) quality level validation
+ Storage Caching: Implemented in-memory caching (cachedQualitySettings) for localStorage to reduce read/write frequency and overhead
+ Smart Quality Check: Added logic to skip processing if isQualityAlreadyMax() returns true

### Shortcuts
Play / Pause shortcut no longer shows YouTube player UI
+ When running shortcut in fullscreen, the player UI (controls) and clock UI (if enabled) is hidden temporarily and dismissed automatically
+ When running shortcut with player UI visible, the player UI will not be affected
+ Perfect functionality after pause -> controls and clock will be visible as normal

### OLED-care mode
+ "Up next" screen now has a black background
+ Black background re-applied to the video selector underneath videos at 100% opacity by default
+ + 4th page added called "UI Tweaks" to allow you to adjust the opacity to your liking
+ Black background on text removed

## Changes
+ Moved multi-line video title fix to 4th page "UI Tweaks" section as a toggleable option

## Optimizations

### AdBlock
+ Reduced code complexity and improved code reuse

### SponsorBlock
+ Cache legacy webOS version check
+ General optimizations and improvements 

### Show Time in UI
+ Code redundancy fixes

### ui.js
Performance: Replaced expensive <style> tag injections with efficient CSS class toggling for the Play/Pause shortcut
Refactor: Consolidated scattered CSS injections (Logo, Endcards, UI hacks) into a single initGlobalStyles() function

## [0.6.8] - 2026/01/07

## Optimizations

### Observer Logic Optimizations

+ SponsorBlock: Observe ytlr-progress-bar from ytlr-app
+ Screensaver Fix: Observe ytlr-player__player-container from querying document.body to find the video element
+ Force Max Quality: Observe ytlr-player__player-container from querying document.body to find .html5-video-player

### AdBlock.js
+ Added additional early exit optimization

### General
+ Added additional code safety checks
+ Code cleanup/removal of unused functions and objects

### Force Max Quality
+ Cache last time value when modifying local storage to not spam multiple times during video playback state

## Fixes

### Show Time in UI
+ Fixed overlay sometimes not hiding on video fullscreen

### General
+ OLED Care Mode: Added additional YouTube UI elements to pure black theme
+ Config UI visual adjustments/fixes

### Force Max Quality
+ Change video state to STATE_PLAYING from STATE_BUFFERING to further improve black screen issue on first video load
++ On first video load, it might take up to 15 seconds for max quality to kick in

### Upgrade Thumbnail Quality
+ Fix max thumbnail quality - webosbrew's original code
+ Waterfall detection: Picks the highest quality thumbnail available for each thumbnail (maxres → sd → hq)
+ Optimize body observer - observe ytlr-app by default, document.body as fallback
+ Many improvements for race conditions, memory leaks, error handling, object creation, type safety, mutation observer, early returns, and cleanup function
+ Overlays higher resolution thumbnail on top of existing to prevent pop-in effect for seamless visuals
+ Converted from TypeScript to JavaScript

### webOS 3
+ Fix Force Max Quality
+ Fix additional incompatible css rules on SponsorBlock UI panel

## Removed
+ Removed search history injection for the time being due to bugs

## [0.6.7] - 2026/01/02

## Added

Added new theme to config UI: Blueprint
Added logo to config UI header
+ Click the logo to toggle between themes

Force Max Quality now sets the local storage key yt-player-quality to 4320 (max) on load/video changes

Added "Display Time in UI" from https://github.com/webosbrew/youtube-webos - https://github.com/NicholasBly/youtube-webos/issues/32
+ Improvement: Time UI background now matches background color based on OLED mode toggle

## Changes

Added code to ensure config UI is closed when activating OLED mode so the persistent keepalive has access to YouTube's controls

## Fixes

Attempted fix to black screen on first video load using Force Max Quality
+ Only sets max quality on buffering state instead of buffering and unstarted state
Fixed shortcut keys activating on the search page
Fixed shortcut keys with no action assigned toggling the player UI when pressed
Fixed config UI css rules that weren't compatible with webOS 3

### SponsorBlock.js

Clamp segments that are outside the bounds of the video duration
If segments start after the video's duration, they won't show on the progress bar
+ Sometimes SponsorBlock segments are submitted and the video creator edits something out of the video making it shorter, causing segments to start after the video ends

## YouTube UI Updates - yt-fixes.css

Video player: multiline video titles closes gap between lines, making it easier to read on new UI

## [0.6.6] - 2025/12/29

## Added
Feature request - OLED black screen keepalive to keep videos playing indefinitely - https://github.com/NicholasBly/youtube-webos/issues/30
Feature request - added css override rules for fixing YouTube's stats for nerds panel - https://github.com/NicholasBly/youtube-webos/issues/28

## SponsorBlock.js

Implemented skip chaining
+ Recognizes when multiple segments run parallel and only skips to the end of the chain, making one clean skip
+ Each segment in the chain will be listed in the notification

Implemented high precision skipping
+ When within 1 second from a segment, a high precision animationFrame waits for the exact frame to skip
+ + Fixes skipping taking too long where you might see a few frames within the segment

## AdBlock.js
### Cosmetic Filtering
Added "Top Live Games" and "Remove Shorts (Global)"
+ "Remove Shorts Global" replaces "Remove Shorts From Subscriptions" and simply removes shorts on every navigation page

### Performance

Rewrote adblock + cosmetic filtering engine
+ 15-20x faster filtering through schema path optimization
+ + Direct scan to known locations in JSON instead of blindly searching 100,000+ lines on every page reload
+ + If the direct path search fails due to YouTube server-side changes, it falls back to the original method, which ensures full functionality
+ + Saves 200-400ms per page load and reduces CPU cycles significantly

### Optimizations

+ Early Exit - added logic to instantly skip processing for irrelevant network responses (logging, metrics, etc.).
+ Optimized path access with caching - eliminates repeated .split() calls
+ Replaced includes() with indexOf() for better string comparison performance
+ Added comprehensive error handling with try-catch throughout filtering pipeline
+ Implemented fallback deep search when schema patterns don't match

### Bug Fixes

+ Fixed inefficient title checking that called getShelfTitleOptimized() 2-3x per shelf
+ Added missing parse error handling to prevent crashes on malformed JSON
+ Fixed config cache to properly update on configuration changes
+ Added fallback mechanism for unknown/new YouTube API response types

+ Added webOS 3, 4, and 6 to the existing webOS 5 SponsorBlock logic fixing skipping infinite loop/restart bug - https://github.com/NicholasBly/youtube-webos/issues/26#issuecomment-3693879890

## Webpack / Building

Added dual build capability
+ Build modern version (no polyfills, supports webOS 22 + via command: npm run build:modern)
+ Build legacy version (webOS 3.0 + with npm run build)

Shortcuts via build-local modern.cmd and build-local.cmd

+ Fixed .cmd shortcuts always performing a clean install, leading to slow build times
+ + Checks if node_modules folder exists already, if not, perform a clean install

## [0.6.5] - 2025/12/23

## Note

Starting with this build, there are two versions available:

**webOS 22+ (Optimized)**
+ Runs native ES6+ code with no transpilation (translated code) for maximum performance
+ Removes 130kb+ of polyfills and compatibility layers from the compiled script: ~100kb vs. ~230kb
+ Requires webOS 22 or newer

**Legacy (All Devices)**
+ ES5-transpiled code with polyfills for compatibility
+ Works on webOS 3.0 and newer
+ Same functionality as all previous releases
+ ~230kb file size to stay under 250kb performance target

## Code Optimizations

### SponsorBlock

Performance: Implemented additional AbortController logic to fix race conditions where segments from previous videos could persist during rapid navigation
Optimization: Added debouncing to initialization and cached muted segment value to reduce CPU usage during playback

### Return YouTube Dislike

Modern code improvements: Abort controller and intersection observer functions available on webOS 22 +
+  Instead of adding polyfills to support webOS 3, kept it simple and just added fallback functionality to keep the bundle light and efficient

Switched mutation observer from document.body to zylon-provider-3 to reduce an optimize CPU usage

Fixed pop in of dislike value when opening description panel
+  Implemented css builder for building/deploying description panel - more efficient and instantaneous when opening

Fixed panelContentObserver memory leak
Fixed race condition on cleanup
Fixed redundant panel queries
Fixed style pollution across instances

### Force Max Quality

Switched from html body MutationObserver to polling (60-80% CPU reduction)
Fixes: memory leaks, race conditions, deduplications
All resources properly cleaned up
Code reduction

### ui.js

Removed keypress and keyup eventListeners - fixes duplicate actions and unnecessary listeners
Optimized notification function - cached container reference, eliminating DOM queries after first call
Fixed redundant preventDefault calls - Cleaner logic, only prevents when needed
Fixed highlight jump race condition - Prevents default early, better error handling
Updated OLED mode - Uses cached notification container

## Fixes

Fix to Subtitles toggle / comments toggle
+  Fixed webOS 3 missing polyfill for toggle comments
+  Depending on webOS you might need to toggle the YouTube player UI once for subtitles/comments to work

Fixed outro segments on webOS 5 and 6 potentially setting video playback to a time longer than the video length, causing the video to loop - https://github.com/NicholasBly/youtube-webos/issues/26
+ For webOS 5, the last segment skip within 0.5s of video duration will temporarily mute the video to not cause an audio blip

Fixed config UI sometimes losing focus if YouTube is loading something in the background

Fixed config UI fighting for focus if opened on top of a playing video with the progress bar visible, causing inability to scroll options temporarily

Fixed notifications duplicating on key presses

## Removed

Removed debug menu for main release

Removed notifications for shortcut toggling comments in video

## [0.6.4] - 2025/12/17

## Added

### Debug Menu
- Triggered by pressing the 0 key 5 times in a row while config UI menu is open
-- Added "qrious" dependency to generate QR codes

#### Features:
- Generate QR code of last 50 lines of console logs
-- Must enable checkbox "Enable console log collection" before console log data can be captured for collection

- Generate QR code of localStorage saved configuration

## Performance Optimizations

### AdBlock.js

Note: Should result in noticeably faster load times between page switching and video loading

Cached config values for AdBlock, remove shorts, hide guest prompts
-- 40-50% reduction in config read during JSON parsing

Early Exit Optimizations
-- reduce CPU usage and skip JSON filtering when unnecessary

Cap maximum depth limit to findFirstObject
-- Safety feature to prevent stack overflow

Updated var -> const/let for modern syntax

Previously implemented destroyAdblock() function is now called whenever AdBlock checkbox is disabled
-- This will also disable "Remove Shorts From Subscriptions" and "Hide Guest Prompts" as these rely on the AdBlock JSON filtering engine (same behavior, but more transparent now)

## Visual Changes

Added sections to main config UI page

Cosmetic Filtering -> Ad Blocking, Remove Shorts From Subscriptions, Guest Mode: Hide Sign-in Buttons (if applicable)
Video Player -> Force Max Quality, Hide Endcards, Return YouTube Dislike
Interface -> Auto Login, Upgrade Thumbnail Quality, Hide YouTube Logo, OLED-Care Mode, Disable Notifications

## Fixes

Fixed Return YouTube Dislike not displaying description panel correctly when language was not English

Reverted dependency update to fix performance degradation for some users (from 0.6.4 build 2)

## [0.6.3] - 2025/12/16

## Performance Optimizations

### SponsorBlock

Observe ytlr-app instead of the entire document.body for DOM changes, providing a significant performance and efficiency uplift

## Bug Fixes

### AdBlock.js

Fix Block Shorts in Subscriptions - small typo from 0.6.2 update

## Updates

Bump Dependencies

## [0.6.2] - 2025/12/15

### Note

Thank you for supporting my YouTube webOS extension. To those providing bug reports, feature requests, and feedback, I greatly appreciate it!

New builds will be more thoroughly tested than before thanks to your feedback. If you'd like to test the latest updated builds before release, check the test branch. I will be uploading new builds there frequently. So far this 0.6.2 build has produced 8 test builds published there. 

## Added

Added third page to config UI - "Shortcuts"
- Allows programming custom shortcuts to the 0-9 keys on the LG remote during video playback

Options:
-- Play/Pause Toggle
-- Skip Forward 15 seconds
-- Skip Backward 15 seconds
-- Toggle Closed Captions/Subtitles
-- Toggle Comments Menu
-- Skip to start of next chapter
-- Skip to start of previous chapter

Added "Disable Notifications"

## Performance Optimizations

config.js: Added configRemoveChangeListener API
- Previously there was no way to stop listening to setting changes, causing memory leaks when components were destroyed

### AdBlock

Refactored to support safe initialization and destruction

Added protection against "double-hooking" JSON.parse (preventing stack overflows on script reloads)

Implemented a smarter JSON parsing system:
- Instead of intercepting and processing every single JSON, it will only parse JSON when necessary

- Player Ads: Only search for playerAds if playerResponse or videoDetails exists
- Home/Guest Prompts: Only search for tvBrowseRenderer or sectionListRenderer
- Shorts: Only search gridRenderer if we are in a browse response and only when the Subscriptions tab is loaded

Removed "Remove Shorts From Subscriptions" toggle if the user is in guest mode. This disables useless JSON parsing to improve performance

### SponsorBlock

Fixed multiple memory leaks in the SponsorBlockHandler
- Now correctly tracks and removes configuration change listeners in destroy()
- Cleaned up injected CSS styles (<style id="sb-css">) when the instance is destroyed
- Centralized listener management to ensure no old event handlers remain active after video navigation

- Cache highlight timestamp for faster playback
- Prioritize video playback on segment skip for faster segment skipping
- Optimization: sort segment data immediately on video load
- Optimization: observePlayerUI() now only observes the video container instead of the entire html body
- Optimization: Track and auto cleanup all pending animation frame requests and cancel them when destroy() is called.
- Fixed display of segment overlays on videos with chapters (previously did not align properly when segment bar changed sizes)

## General Fixes

Fixed Chapter Skip when YouTube player UI was not loaded
-- The YouTube player UI (progress bar) must be opened at least once in order to get data on chapters for the chapter skip feature to work
-- The fix will automatically detect when the chapter bar is present but the chapter data is missing
-- It will then toggle on the player UI quickly to grab that data and skip properly. This only occurs once per video load

Fixed config UI spacing on older webOS versions

## [0.6.1] - 2025/12/08

## Added

### SponsorBlock

Added a segment list overlay on the right side of the screen when viewing SponsorBlock settings during video playback.

<img width="1280" height="720" alt="webOS_TV_23_Simulator_fiQJN1gMbf" src="https://github.com/user-attachments/assets/021722c6-11c7-4d3a-8e5a-d282b0a2a114" />

### Video Playback

Added "Chapter Skip" 

- Press the 5 key on LG remote during video playback to automatically skip to the start of the next chapter. Only available on videos with chapters.

Note: Since the 0-9 keys aren't utilized for anything during video playback, let me know what other features you'd like added as quick shortcuts.

### Guest Mode

Hide giant "Make YouTube your own" banner that appears on the home page

## Fixes

Search History Fix: Added 500ms wait for YouTube to naturally populate the search history before trying to inject results, fixing UI overlap in some cases

## Changes

Code cleanup of unused functions

Removed userscript map file to decrease .ipk file size (~100kb from ~420kb)

## [0.6.0] - 2025/12/05

### Added

Homebrew channel support (beta)
Add the following URL to the repo list: https://raw.githubusercontent.com/NicholasBly/youtube-webos/main/repo.json

### Fixes

- Fixed "Remove Shorts From Subscriptions" https://github.com/NicholasBly/youtube-webos/issues/14
- Fixed SponsorBlock initialization compatibility issue with older webOS versions - https://github.com/NicholasBly/youtube-webos/issues/15

## [0.5.9] - 2025/12/05

### Config UI panel

Note: When adding new features the config panel ran out of space. So I decided to make a two page UI to have the main settings first and then the SponsorBlock settings second. Press left/right on your LG remote to switch pages.

- Fixed non-music segments not showing a color picker option
- Fixed old janky navigation behavior with left/right arrow buttons

### SponsorBlock

- Added Filler Tangents/Jokes segment type (default: disabled)
- Added Hook/Greetings segment type (default: disabled)
- Added mute segment type (default: disabled)

Bump (update) dependencies

## [0.5.8] - 2025/12/02

### Performance Enhancements

SponsorBlock: Implemented category config caching to eliminate expensive storage reads during video playback (approx. 90% CPU reduction in time-check loop).

SponsorBlock: Throttled UI mutation observer to reduce idle CPU usage when player controls are visible.

AdBlock: Added fail-safe error handling to JSON.parse hook to prevent application crashes on unexpected data structures.

Core: Added safety timeouts to waitForChildAdd utility to prevent memory leaks from zombie observers.

YT-Fixes: Optimized sign-in prompt detection to reduce DOM scanning frequency.

General: Added AbortController support to network requests to prevent hanging threads on slow connections.

### Changes

Removed "Enable" word in green UI panel labels as the checkbox is self explanatory

Capitalized checkbox labels for main settings

## [0.5.7] - 2025/11/28

### Added

Added "Force Max Quality" option to green button UI

## [0.5.6] - 2025/11/28

### Green Button UI

Moved panel offset to the left to better view other page elements

### Added

Added a restore recent search history feature to yt-fixes.js

-- Sometimes, the recent search history can be blank

-- Fix detects when the search history is empty, and looks for the recent search data in local storage and injects it back in

-- Fix only runs once on startup the first time you visit the search page, and caches it for the rest of the session

-- Might not work if the actual local storage key was deleted / doesn't exist (I don't know why that can happen but it does, another YouTube bug)

### Bug Fixes

Fixed SponsorBlock segments not appearing on ytlr-multi-markers-player-bar-renderer on the old UI (was only looking for [idomkey="slider"] (new UI selector) instead of [idomkey="progress-bar"]) (old UI selector)

Jump to highlight now works at any point in the video

## Return YouTube Dislike

### Performance & Efficiency

Debounced Observers: Switched from checking every single added node to a throttled approach that waits for DOM activity to settle, significantly reducing CPU load.

Batch Styling: Replaced individual style property updates with batch CSS application to reduce browser reflows and layout thrashing.

Optimized Loops: Replaced slower iterators with standard loops for faster execution on embedded processors.

### Stability & Fixes

Race Condition Prevention: Added active state checks to asynchronous callbacks, preventing errors if the user navigates away while data is loading.

Robust Navigation: Replaced fragile manual string parsing with the standard URL API to reliably handle hash changes and parameters.

Memory Safety: Improved cleanup logic to ensure observers and timers are strictly destroyed to prevent memory leaks.

### Code Quality

Centralized Selectors: Moved hardcoded class names into a single configuration object for easier maintenance and updates.

Memory Optimization: Implemented method binding in the constructor to reuse function references rather than creating new instances on every execution.

## adblock.js

### Performance & Efficiency

Unified JSON Interceptor: Merged shorts.js logic into adblock.js to eliminate double-wrapping of JSON.parse, reducing interception overhead by 50%.

Removed Recursive Scanning: Replaced the expensive O(N) recursive search (findFirstObject) with O(1) direct path lookups for Shorts removal.

Fail-Fast Logic: Implemented early exit checks to skip processing on non-relevant API responses, significantly reducing CPU usage on the main thread.

Memory Efficiency: Switched to in-place array mutation for filtering content, reducing garbage collection pressure and memory spikes.

## [0.5.5] - 2025/11/26

### Removed

- Removed webOS version from green button UI header except for webOS 25
-- Since webOS version ≠ YouTube UI, we only need to detect webOS 25 to apply the chromecast fix. Everything else will be detected via queryselectors to determine which YouTube UI is running.

### Added

- Updated webOS detection via firmware version
-- If webOS 25 is detected, the chromecast fix is applied to fix the freezing issue

### Fixes

- Unchecking/checking a SponsorBlock segment from the green button UI while watching a video will update the skipping status accordingly

### Performance

- Cached several more elements:

1. UI layout detection
2. simulator only: chrome version detection
3. config mapping for sponsorblock segments

## [0.5.4] - 2025/11/24

SponsorBlock Rewrite | SponsorBlock received a much needed overhaul!

### Summary
1. 99% reduction in CPU usage: setInterval polls 4-10 times a second, MutationObserver only fires when there is an update event.
2. ~80% more efficient: segments were drawn one by one, forcing a layout recalculation for every single segment. Now, DocumentFragment batches everything into 1 single layout calculation.
3. Removed layout thrashing: The old code read properties like .offsetWidth or .contains inside loops, forcing the browser to pause and calculate styles synchronously. The new code uses requestAnimationFrame, allowing the browser to check these values only when it is ready to paint the next frame.

### Massive Performance Overhaul
1. Removed Polling Loops: Replaced setInterval checks with MutationObserver
2. Frame-Perfect Updates: All DOM checks are now throttled using requestAnimationFrame to prevent dropping frames during UI updates
-- This draws segments the instant the progress bar is visible, eliminating slight delays
3. Batch Rendering: Segments are now built in memory using DocumentFragment and appended in a single operation, rather than injecting elements one by one
4. Memory Management: Implemented a better destroy() method that cleanly disconnects all observers and event listeners to prevent memory leaks

### Fixes

- Readded css rules for SponsorBlock on older webOS versions that aren't using the new UI yet (should make compatibility the same as 0.5.2 and before)
- Fixed Guest Mode button not being hidden on new UI

### Other Improvements

- Cached some new elements from 0.5.0+ for better performance
- New SponsorBlock rewrite reduces file size of userScript.js from 213kb to 194kb

## [0.5.3] - 2025/11/22

### Notes
YouTube has started rolling out a new UI on most webOS versions.
From my testing, all webOS versions from 6 through 25 are all being served the new UI.
If you're still on the old UI and have no bugs, please feel free to stay on 0.5.2 - I cannot test the old UIs anymore

### YouTube's New UI Fixes
- Fixed Return YouTube Dislike UI on description page (YouTube's new UI is broken, so if they fix it, expect it to break again :/)
--No longer rely on specifically webOS version, apply if the new UI is detected
- Implemented new SponsorBlock rules to detect YouTube UI instead of relying on webOS version only
- Fixed SponsorBlock segments not appearing on progress bar if the loaded video lacks a multi-markers-player-bar-renderer

### Added
- Enhanced webOS version detection

### Other Fixes
- Fixed casting from android/iOS

### Other / File Size Reductions
- Added cssnano to remove comments from userScript.js build
- Disable source maps for production
- Bump dependencies
- Implement some older bug fixes from webosbrew

### Known Issues / Fixed in next version
Guest Mode button not being hidden
SponsorBlock segments appear slightly off-center when progress bar is not focused

## [0.5.2] - 2025/11/17

## Features & Improvements

Guest Mode: hide sign-in button
-- When in guest mode, a new option appears in the UI panel to hide the "sign in to subscribe" button underneath videos.
-- yt-fixes.js added for applying this tweak

UI panel visual enhancements
-- Added webOS version to header
-- Increased font size, reduced spacing

Attempt to fix Android casting issue

## [0.5.1] - 2025/11/12

## Features & Improvements

### Return YouTube Dislike
* **Native UI Integration:** Moved the dislike count from button tooltips to the main video description panel. It now appears natively alongside Likes and Views.
* **Dynamic Layout Engine:** Implemented a smart layout shifter that automatically adjusts content spacing to prevent button overlaps, regardless of the video description length.
* **Multi-Version Support:** Added specific CSS selectors and spacing rules to ensure perfect rendering across **webOS 23, 24, and 25**.
* **Visual Tweaks:** Fixed the alignment of the "Date" element to ensure it centers correctly on its own line when the Dislike count is present.

### SponsorBlock
* **webOS 25 Support:** Optimized segment rendering for the newer OS.
* **Dynamic Visibility:** Segments now correctly disappear when the player progress bar is hidden.
* **Focus Scaling:** Segments now correctly resize and fit the progress bar during focus/unfocus states.

### Core / Internal
* **webOS 25 Support:** Added general compatibility for webOS 25.
* **Version Detection:** Added `webos-utils.js` to accurately map User Agent Chrome versions to webOS versions (based on [LGE Specifications](https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine)). This ensures visuals and features load with the correct version-specific rules.
* **Major Version Improvements:** Sponsorblock and Return YouTube Dislike now have individual rules for each webOS version for better functionality.

## [0.5.0] - 2025/11/11

### Added

- Red Button: Toggle OLED black screen
- yt-fixes.css - add transparency to black box underneath video player (60%)
- Bump dependencies

### Removed

- Red Button: 2x speed playback (wasn't working for most, might come back)

## [0.4.9] - 2025/11/03

### Added

- Return YouTube Dislike + UI Toggle
  - ++ Hover over the Like/Dislike button on a video to see each value
- Added pure black UI containers (pull request from tomikaka22)

### Fixed

- Fixed black screen when viewing controls / skipping forward or backward
- Fixed sponsored segments not showing on progress bar
- Fixed sponsored segments attaching to the wrong object initially / flickering
- Setup mutation observer to keep segments perfectly attached without delay

### Removed

- Removed auto login button press, mutationobserver, and handling app resume (no longer needed)

## [0.4.8] - 2025/07/24

### Changed

- Auto Login: Will now detect when the app is resumed from the background/sleep state and bypass the nag screen.
- Auto Login: Opening this app with Auto Login enabled will modify local storage time values to prevent the nag screen from appearing for 7 days. Will stack every time you open the app. Credit to reisxd for this solution on Tizen OS https://github.com/reisxd/TizenTube/

## [0.4.7] - 2025/07/23

### Fixed

- Auto Login: Fixed compatibility issue with webOS 23

### Added

- Auto Login: Added MutationObserver to look for body class changes for identifying the nag screen to bypass instead of only looking at the first 15 seconds of YouTube app load
- Auto Login: Added secondary check for nag screen if it was not bypassed by key code 13 as some webOS versions / remotes have a different key code

## [0.4.6] - 2025/07/11

### Changed

SponsorBlock Optimizations:
- Network - API fallback added, timeout handling
- Memory - centralized management system to prevent memory leaks
- Performance - caching for DOM elements
- Efficiency - reduced repeated queries
- Error handling/logging improvements
- Resource Cleanup

### Added

- Red button on LG remote now changes playback speed between 1x and 2x

## [0.4.5] - 2025/07/09

### Fixed

- AdBlock bug causing empty search suggestions (present in webosbrew version)

### Changed

- Slight UI change

## [0.4.4] - 2025/07/07

### Added

- "Hide end cards" toggle
- Auto login now actively and efficiently looks for the login screen instead of only at startup. Only watches for class attribute changes on the body element.

### Fixed

- UI element order

### Changed

- Update dependencies

## [0.4.3] - 2025/07/04

### Added

- "Auto Login", enabled by default. Whenever YouTube triggers the login screen, Auto Login will automatically log you in to bypass it
- UI optimizations

## [0.4.1] - 2025/06/09

### Added

- OLED-care mode (changes UI elements of options panel to black and gray)
- Manual color selection of SponsorBlock segments

### Fixed

- Manual segment selection and crashing issue

## [0.4.0] - 2025/06/09

### Added

- Redesigned menu UI
- "Show highlight segments"
- Highlight segment is now shown on the progress bar
- "Jump to highlight with blue button"

### Fixed

- Colored button mappings for blue and red buttons

## [0.3.9] - 2025/06/09

### Added

- Changed App Icon to mimic official YouTube App

### Fixed

- Sponsored segments not showing on preview bar

## [0.3.8] - 2025/05/10

### Fixed

- [#290](https://github.com/webosbrew/youtube-webos/pull/290): Fix "Remove Shorts from subscriptions" feature for new page format (@JaCzekanski)

## [0.3.7] - 2025/04/05

### Added

- [#273](https://github.com/webosbrew/youtube-webos/pull/273): Integrate recap/preview skipping for SponsorBlock (@LeviSnoot)

### Fixed

- [#278](https://github.com/webosbrew/youtube-webos/pull/278): Fix default shadow class name (@gartnera)
- [#280](https://github.com/webosbrew/youtube-webos/pull/280): Fix CSS patches for new YT class naming (@fire332)

## [0.3.6] - 2025/01/05

### Fixed

- [#235](https://github.com/webosbrew/youtube-webos/pull/235): Fix shorts (@fire332)

## [0.3.5] - 2024/12/27

### Added

- [#201](https://github.com/webosbrew/youtube-webos/pull/201): Blocked shorts in subscriptions tab (@JaCzekanski)
- [#236](https://github.com/webosbrew/youtube-webos/pull/236): Add option to upgrade thumbnail quality (@fire332)

### Fixed

- [#104](https://github.com/webosbrew/youtube-webos/pull/104): Disabled SponsorBlock on previews (@alyyousuf7)
- [#204](https://github.com/webosbrew/youtube-webos/pull/204): Fixed transparency under UI (@atomjack; thanks to @reisxd)
- [#239](https://github.com/webosbrew/youtube-webos/pull/239): Fix missing math font (@fire332)
- [#240](https://github.com/webosbrew/youtube-webos/pull/240): Fix missing voice search (@fire332)
- [#242](https://github.com/webosbrew/youtube-webos/pull/242): Fix checkbox click in the YTAF config UI (@fire332)

### Changed

- [#179](https://github.com/webosbrew/youtube-webos/pull/179), [#183](https://github.com/webosbrew/youtube-webos/pull/183): Updated CLI instructions (@throwaway96, @ShalokShalom)
- [#206](https://github.com/webosbrew/youtube-webos/pull/206): Added old WebKit to targeted browsers (@throwaway96)
- [#208](https://github.com/webosbrew/youtube-webos/pull/208): Changed description of enableSponsorBlockMusicOfftopic setting (@throwaway96)
- [#234](https://github.com/webosbrew/youtube-webos/pull/234): Update dependencies (@fire332)
- [#238](https://github.com/webosbrew/youtube-webos/pull/238): Misc dev changes (@fire332)

## [0.3.4] - 2024/04/23

### Added

- [#164](https://github.com/webosbrew/youtube-webos/pull/164): Added an issue template for bugs (@throwaway96)

### Changed

- [#146](https://github.com/webosbrew/youtube-webos/pull/146): Updated a bunch of dev stuff (@fire332)
- [#150](https://github.com/webosbrew/youtube-webos/pull/150): Added myself to FUNDING.yml (@throwaway96)

## [0.3.3] - 2024/03/31

### Added

- [#142](https://github.com/webosbrew/youtube-webos/pull/141): Blocked some additional ads (@throwaway96)
- [#144](https://github.com/webosbrew/youtube-webos/pull/144): Added support for config change listeners (@throwaway96)
- [#149](https://github.com/webosbrew/youtube-webos/pull/149): Added ability to hide YouTube logo (@throwaway96; thanks to @fire332 and @tomikaka22)

### Fixed

- [#103](https://github.com/webosbrew/youtube-webos/pull/103): Fixed SponsorBlock on videos with chapters (@alyyousuf7)
- [#131](https://github.com/webosbrew/youtube-webos/pull/131): Fixed minor README issue (@ANewDawn)
- [#141](https://github.com/webosbrew/youtube-webos/pull/141): Fixed black background behind video menu (@throwaway96; thanks to @reisxd)
- [#143](https://github.com/webosbrew/youtube-webos/pull/143): Fixed duplicate click bug (@throwaway96)

### Changed

- [#128](https://github.com/webosbrew/youtube-webos/pull/128): Updated workflows and dependencies (@throwaway96)
- [#133](https://github.com/webosbrew/youtube-webos/pull/133): Changed various dev stuff (@throwaway96)
- [#134](https://github.com/webosbrew/youtube-webos/pull/134): Refactored config/UI code (@throwaway96)
- [#138](https://github.com/webosbrew/youtube-webos/pull/138): Changed webpack to production mode by default (@throwaway96)
- [#145](https://github.com/webosbrew/youtube-webos/pull/145): Made observing attributes optional in waitForChildAdd() (@throwaway96)

## [0.3.2] - 2024/03/07

### Added

- [#100](https://github.com/webosbrew/youtube-webos/pull/100): Blocked "Sponsored" tiles (@alyyousuf7)

### Fixed

- [#95](https://github.com/webosbrew/youtube-webos/pull/95): Fixed the appearance of YouTube in the app (@0xBADEAFFE)
- [#96](https://github.com/webosbrew/youtube-webos/pull/96): Fixed launch functionality broken by #95 (@fire332)
- [#102](https://github.com/webosbrew/youtube-webos/pull/102): Fixed minor dev-related stuff (@alyyousuf7)
- [#106](https://github.com/webosbrew/youtube-webos/pull/106), [#120](https://github.com/webosbrew/youtube-webos/pull/120): Updated outdated documentation (@throwaway96)

## [0.3.1] - 2022/01/27

### Fixed

- [#24](https://github.com/webosbrew/youtube-webos/pull/24): Fixed playback time
  tracking again

## [0.3.0] - 2022/01/15

### Fixed

- [#14](https://github.com/webosbrew/youtube-webos/pull/14): Fixed voice search
  on certain TV models
- [#21](https://github.com/webosbrew/youtube-webos/pull/21): Fixed screensaver
  kicking in during non-16:9 videos playback

### Changed

- [#19](https://github.com/webosbrew/youtube-webos/pull/19): Updated internal
  dependencies, cleaned up build setup

## [0.2.1] - 2021/12/26

## Fixed

- Fixed rendering on 720p TVs
- Disabled update prompt on startup

## [0.2.0] - 2021/12/23

### Added

- Added support for autostart (requires manual setup, see
  [README](README.md#autostart))

### Fixed

- Fixed deeplinking from voice search results
- Fixed in-app voice search button on webOS 5.x
- Fixed screensaver kicking in on sponsor segment skips
- Fixed playback time tracking

## [0.1.1] - 2021/11/21

### Fixed

- Use alternative SponsorBlock API URL to work around untrusted Let's Encrypt
  certificates
- Increase initial notification delay

## [0.1.0] - 2021/11/14

### Added

- [#10](https://github.com/FriedChickenButt/youtube-webos/issues/1): Added SponsorBlock integration
- Added configuration UI activated by pressing green button

## [0.0.2]

### Added

- [#2](https://github.com/FriedChickenButt/youtube-webos/issues/2): Added DIAL startup support.
- [#3](https://github.com/FriedChickenButt/youtube-webos/issues/3): Added webOS 3.x support.
- Enabled quick start.
- Disabled default splash screen

### Fixed

- Disabled back button behaviour to open the Home deck.

## [0.0.1]

### Added

- Created basic web app which launches YouTube TV.

[Unreleased]: https://github.com/foxi69/youtube-webos/compare/v1.0.0...main
[1.0.0]: https://github.com/foxi69/youtube-webos/compare/v0.12.0...v1.0.0
[0.12.0]: https://github.com/foxi69/youtube-webos/compare/v0.11.1...v0.12.0
[0.11.1]: https://github.com/foxi69/youtube-webos/compare/v0.11.0...v0.11.1
[0.11.0]: https://github.com/foxi69/youtube-webos/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/foxi69/youtube-webos/compare/v0.9.2...v0.10.0
[0.9.2]: https://github.com/foxi69/youtube-webos/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/foxi69/youtube-webos/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/foxi69/youtube-webos/compare/v0.8.8...v0.9.0
[0.8.8]: https://github.com/foxi69/youtube-webos/compare/v0.8.7...v0.8.8
[0.8.7]: https://github.com/foxi69/youtube-webos/compare/v0.8.6...v0.8.7
[0.8.6]: https://github.com/foxi69/youtube-webos/compare/v0.8.5...v0.8.6
[0.8.5]: https://github.com/foxi69/youtube-webos/releases/tag/v0.8.5
[0.3.1]: https://github.com/webosbrew/youtube-webos/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/webosbrew/youtube-webos/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/webosbrew/youtube-webos/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/webosbrew/youtube-webos/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/webosbrew/youtube-webos/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/webosbrew/youtube-webos/compare/0.0.2...v0.1.0
[0.0.2]: https://github.com/webosbrew/youtube-webos/compare/0.0.1...0.0.2
[0.0.1]: https://github.com/webosbrew/youtube-webos/releases/tag/0.0.1
