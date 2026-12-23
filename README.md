<div align="center">
  <img src="docs/images/icon.png" width="112" alt="">
  <h1>Coda Player</h1>
  <p><strong>Your music files, your Spotify playlists and your record shelf in one library.</strong></p>
  <p>A Mac app for people whose collection lives in more than one place.</p>
  <p><a href="https://github.com/marcekvk/coda-player/releases/latest"><strong>Download Coda Player for Mac ↓</strong></a> &nbsp; · &nbsp; <a href="#get-started">Get started</a> &nbsp; · &nbsp; <a href="#spotify">Spotify</a> &nbsp; · &nbsp; <a href="#privacy">Privacy</a></p>
  <p><sub>macOS 11+ &nbsp; · &nbsp; Apple silicon &amp; Intel &nbsp; · &nbsp; English &amp; German</sub></p>
</div>

![Coda's home screen with a shelf of albums](docs/images/home.png)

## One album, one entry

You own an album as files, saved it on Spotify and have the LP on the shelf. Coda shows it once. Tracks from different sources are matched by ISRC, and each one remembers which source it plays from.

- **Put albums on your shelf.** Home starts with the records you care about right now, followed by suggestions from your own collection.
- **Keep your files where they are.** Link folders on your Mac, or copy and move files into a music folder of your choice.
- **Bring your Spotify playlists.** Import liked songs and mirror playlists. Coda only reads from Spotify and never writes back.
- **Catalogue your records.** LPs, singles, cassettes and CDs, with label, format, genre and cover. Import and export as CSV.
- **Mix sources in one playlist.** Local tracks and Spotify tracks sit side by side, sorted into folders if you like.
- **Read about the artist.** Texts from Wikipedia, Wikidata or MusicBrainz, or your own. You can switch this off.

| Album view | Record collection |
|---|---|
| ![Album view](docs/images/album.png) | ![Record collection](docs/images/records.png) |

<sub>The screenshots use made-up artists and albums.</sub>

## Get started

1. **[Download the latest release](https://github.com/marcekvk/coda-player/releases/latest)**, unzip it and move Coda.app to Applications.
2. **Open Coda.** <!-- notarized:remove --> This build is not notarized by Apple yet, so macOS blocks the first launch. Go to **System Settings → Privacy & Security** and choose **Open Anyway**. You only need to do this once.<!-- /notarized:remove -->
3. **Add a source** under **Settings → Music sources → Add source**: local music, your record collection or Spotify.

Supported files: MP3, M4A, AAC, FLAC, WAV, AIFF, OGG and Opus.

## Spotify

Playback needs Spotify Premium. There are two ways to sign in, both under **Settings → Music sources → Spotify**:

| Option | For whom |
|---|---|
| **Sign in with Coda** | Accounts approved for Coda's Spotify app. Spotify limits this while an app is in development mode. |
| **Use my own Spotify app** | Everyone else. Takes a few minutes, see below. |

<details>
<summary><strong>Set up your own Spotify app</strong></summary>

1. Open the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and create an app.
2. Add this redirect URI exactly as written: `http://127.0.0.1:5174/callback`
3. Enable **Web API** and **Web Playback SDK**.
4. Copy the client ID into Coda and connect. You don't need the client secret.

</details>

Apple Music is not supported yet.

## Privacy

Coda has no account, no tracking and no server of its own. Your library is stored on your Mac.

- **Spotify:** Coda talks to Spotify directly from your Mac, only after you connect it. The sign-in tokens stay on your Mac.
- **Artist info:** Artist names are sent to Wikipedia, Wikidata and MusicBrainz to find texts and images. Turn this off under **Settings → Artist info**.
- **Metadata and covers:** MusicBrainz and the Cover Art Archive are queried when you search for them.
- **Forget a source:** Every source can be removed in its settings. Your files stay untouched.

Back up your library under **Settings → Backup**. The backup does not contain audio files, covers or sign-in data.

## Development

<details>
<summary><strong>Build and test from source</strong></summary>

You need Node.js, Rust 1.94 or newer and the Xcode command line tools.

```sh
npm install
cp .env.example .env      # optional: a Spotify client ID for "Sign in with Coda"
npm run tauri dev         # Mac app
npm run dev               # web version at http://127.0.0.1:5173

npm test
(cd src-tauri && cargo test)
```

Built with Tauri 2, React, TypeScript, Tailwind and Zustand.

</details>

<details>
<summary><strong>Package a release</strong></summary>

`./scripts/release-macos.sh` builds the universal app and writes the ZIP and its checksum to `release/`. With a Developer ID certificate in the keychain it also signs, notarizes and staples the app, then checks the unpacked ZIP with Gatekeeper. Without one it signs ad hoc.

</details>

---

Released under the [MIT License](LICENSE).

<sub>Coda Player is an independent project. It is not affiliated with or endorsed by Spotify or Apple, or with other products named Coda.</sub>
