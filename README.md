<div align="center">

# GeoGuessr Streaks+

All-in-one **Country**, **State/Region**, and **Hedge** streak tracker for [GeoGuessr](https://www.geoguessr.com/).

<br />

<a href="https://github.com/Lonanche/geoguessr-streaks-plus/raw/main/geoguessr-streaks-plus.user.js">
  <img src="assets/install-button.svg" alt="Install GeoGuessr Streaks+" width="380" height="60" />
</a>

<sub>Requires <a href="https://violentmonkey.github.io/">Violentmonkey</a> or <a href="https://www.tampermonkey.net/">Tampermonkey</a> • Automatic updates enabled</sub>

</div>

## Installation

1. Install a userscript manager such as [Violentmonkey](https://violentmonkey.github.io/) or [Tampermonkey](https://www.tampermonkey.net/).
2. Click the **Install GeoGuessr Streaks+** button above (or open [`geoguessr-streaks-plus.user.js`](https://github.com/Lonanche/geoguessr-streaks-plus/raw/main/geoguessr-streaks-plus.user.js) directly). Updates are handled automatically via `@downloadURL` / `@updateURL`.

## Features

- **All-in-One Streak Tracking:** Track Country, State/Region, and Hedge (configurable score threshold, default `20,000` pts) streaks simultaneously in a single userscript, with independent toggles for each tracker, optional sovereign territory grouping, and Challenge support.
- **Reliable Reverse Geocoding:** Resolves guess and actual coordinates via OpenStreetMap Nominatim with local caching, automatic retry on transient errors, and streak protection if a lookup fails.
- **Native GeoGuessr Theme & Inline Result Pill:** Matches GeoGuessr's HUD styling and displays a compact inline result pill directly above the round result bar.
- **Hold `V` / Hide UI Sync:** Automatically hides and restores alongside GeoGuessr's Hold `V` shortcut and the in-game Hide UI toggle.
- **In-Page Settings Modal & Undo History:** Click the HUD to configure options, manually adjust or reset streaks, and revert accidental changes with a 25-step undo stack per streak (synced across tabs).

## Default Keyboard Shortcuts

Shortcuts are active on GeoGuessr game pages (and can be toggled in the settings modal).

| Streak | Increment (`+1`) | Decrement (`-1`) | Reset (`0`) | Undo |
| :--- | :---: | :---: | :---: | :---: |
| **Country** | `1` | `2` | `0` | `8` |
| **State / Region** | `Alt+1` | `Alt+2` | `Alt+0` | `Alt+8` |
| **Hedge** | `5` | `6` | `9` | `7` |

---

Inspired by [miraclewhips' GeoGuessr userscripts](https://github.com/miraclewhips/geoguessr-userscripts).
