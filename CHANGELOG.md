# Changelog

## Unreleased

- The app is available for Android. It plays music natively, also in the background and with the page closed, with controls in the notification, on the lock screen and on Bluetooth devices. Folders stay where they are and need no storage permission. The equalizer sounds the same as everywhere else.
- Discover on Android shows songs, artists, albums and playlists, and plays what is in the library. Streaming and downloads stay part of the desktop app.
- The desktop app is available for Linux on x86_64, as a `.deb` package and an AppImage.
- The desktop app starts on systems without IPv6.
- The background of the player is blurred more, and more and more toward the lyrics without a visible edge. Lyrics fade out at the top and bottom instead of being cut off.
- The background keeps up when songs are skipped quickly: it no longer jumps, stays on the cover of a skipped song, or shows the previous cover for a song without one.
- The equalizer works for streamed songs. It used to change only what plays from the device. It also makes room for what it boosts instead of distorting loud songs, keeps custom bands after a restart, and leaves the audio alone completely when it is off.
- Phones have a new navigation with search, home, library and settings. Albums, artists and playlists are switched within the library.
- The system shows the playing song for local and downloaded music in the desktop app, instead of the title of the open page such as "Discover • Adi Music". Every place that names the current song uses the same details, and files without tags are named after the file.
- The player no longer closes or flashes an old cover while the details of the next song are read.
- Lyrics stay readable on bright covers: the background is blurred more and more toward them and darkened as much as the cover needs. Their source is shown below them.
- Visual effects can be reduced in Settings, and are reduced automatically on slow devices. The background of the player stands still while paused.
- "Auto" motion follows the reduced motion setting of the system.
- Shelves are carousels, albums, artists and playlists can be played next or queued from their play button.
- YouTube Music playlists of any size are imported completely instead of ending at 100 songs. The import shows its progress, can be cancelled, and can be completed later if the connection fails.
- Playlist downloads can be cancelled, continue while other pages are open, and fetch only the missing songs.
- Artists, albums and playlists have their own pages in the desktop app, with pictures, biographies, popular songs, discographies and related artists.
- Searching for an artist shows their profile above the results.
- Discover opens with recommendations, mixes and new releases. They are picked on the device from what you like and play, and songs can be marked as not interesting.
- Artists in the library show their picture, their albums and their online profile in the desktop app.
- Streaming and downloads are offered in the desktop app only.
- macOS Now Playing shows the title, artist, album and cover of streamed songs instead of the title of the YouTube page, and its buttons control the player.
- Covers of local files reach the system media controls again, and a new song no longer shows the previous cover while its own is loading.
- Downloads without yt-dlp work again where YouTube rejected them with HTTP 403. They are also copied to the Music folder.
- yt-dlp is found when it starts slowly, was installed while the app runs, or was installed with pip. A download is kept if only tagging it failed.
- Lyrics translation works again, also for short lines, mixed languages and romanized lyrics.
- Corrected yt-dlp single-track download flags and progress output parsing.
- Discovery favorites and playlist additions save track metadata without downloading audio.
- The desktop app asks before it installs an update, and update downloads no longer fail because of spaces in file names.
- Animated artwork is off by default, because it sends song details to a third party. It can be enabled in Settings.
- Covers from YouTube Music are no longer blocked by the content security policy.
- Offline support no longer depends on the host serving hidden files.
- Lyrics are requested with the correct duration.
- Artists whose names contain "&" or a comma are no longer split when YouTube Music lists artists separately.
- A failed playlist import no longer leaves partial data, and importing again extends the existing playlist.
- Rescanning a folder no longer removes songs whose file could not be read, along with their playlist entries and history.
- A failed scan is reported instead of claiming that no new tracks were found, and a broken cover no longer keeps a song out of the library.
- Changing the tags of a song removes the album and artist it leaves behind, and updates the album cover.
- System media controls keep working after the page reloads, never return to the previous song, and receive the cover once instead of every second.
- Discord shows the album, and a slow Discord no longer freezes the window.
- The app is much smaller to download, its code is minified again.
- The web app works offline after an update, and removes the files of old versions.
- Song details no longer depend on YouTube's player, which YouTube often blocks, and are looked up again after a failed attempt.
- Album covers replace video thumbnails, and missing durations and artists are filled in.
- yt-dlp uses an installed JavaScript runtime (Deno, Node.js or Bun), which YouTube downloads require.
- Failed downloads state the reason, and a playlist download stops when YouTube blocks the connection.
- Downloads use less memory, and stalled yt-dlp downloads end after ten minutes.
- YouTube Music requests recover when its client configuration changes while the app runs.
- macOS builds also support Intel Macs.
- Restructured the code into layers that CI enforces.
- Fixed the Windows native media artwork file URL format for souvlaki.

These changes are awaiting automated build/test and macOS/Windows manual verification. No release version has been bumped.
