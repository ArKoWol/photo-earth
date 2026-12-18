# Photo Earth

**English** | [Русский](README.ru.md)

A personal 3D globe for your travel photos. Pin the cities you've been to, attach photos to them, and watch the countries you've visited fill with color. Runs on macOS, fully offline.

## Install

1. Download `Photo-Earth_*.dmg` from [Releases](https://github.com/ArKoWol/photo-earth/releases/latest).
2. Open it and drag Photo Earth into Applications.
3. The app isn't signed with an Apple certificate, so macOS blocks the first launch. Open System Settings → Privacy & Security and click "Open Anyway".

Requires macOS on Apple Silicon (M1 or newer).

## How to use

- **Pin a city:** drag the flag from the top of the sidebar onto a city. Use the search to fly to a city you can't find on the map.
- **Add photos:** drop them into the city card or click "Add photos". They're sorted by the date they were taken.
- **Browse:** click a pin, or "All photos" next to a country in the sidebar.
- **Colors:** each visited country gets its own color. Click the dot next to a country in the sidebar to change it.
- **Settings** (gear at the bottom left): language and theme.

Photos are stored as copies up to 3072 px in `~/Library/Application Support/com.arkow.photoearth`. Your originals aren't touched.

## Build from source

Requires Node.js and Rust.

```bash
npm install
npm run tauri build
```

Map data: [Natural Earth](https://www.naturalearthdata.com), [GeoNames](https://www.geonames.org).

---

<sub>Built with love using [Claude](https://claude.ai)</sub>
