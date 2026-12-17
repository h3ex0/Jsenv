# Realm Hub — 30 Idle MMORPGs in One Page

One static page (`index.html`) that hosts a dashboard of 30 idle/incremental MMORPG-themed games.
No build step, no dependencies → deploys straight to GitHub Pages.

## Architecture
| File | Role |
|---|---|
| `index.html` | Single page shell (dashboard + game view containers) |
| `css/style.css` | Theme, per-game hue via `--h` CSS variable, responsive layout |
| `js/games.js` | **Data** for all 30 games (theme, currency, 6 generators, upgrade names, prestige, twist) |
| `js/engine.js` | Economy: costs, rates, offline progress, prestige, saves (localStorage) |
| `js/app.js` | Dashboard, hash routing (`#/g/<id>`), game view, twists, fake MMO chat/leaderboard |
| `.github/workflows/pages.yml` | Deploys the repo root to GitHub Pages on push |

## Shared systems (every game)
- Click action, 6 generator tiers (buy x1/x10/x100/Max), 25-owned milestones (x2 each)
- 10 upgrades (per-generator, click power, global multipliers)
- Prestige ("Ascend") with a themed currency: +10% production per point
- Offline progress (50%, capped at 8h), autosave, export/import save
- MMO flavour: simulated server population, world chat, guild leaderboard
- **All 30 games produce in the background simultaneously**; the dashboard shows live income

## Twists (each game has one)
`crit` 15% x10 clicks · `golden` roaming bonus orb · `combo` click streak up to x2 · `boss` world boss to defeat · `season` rotating Dawn/Dusk/Eclipse bonuses

## The 30 games
| # | Game | Genre | Currency | Twist |
|---|---|---|---|---|
| 1 | Eldoria Online | High Fantasy | Gold | crit |
| 2 | Voidwalkers | Space Sci-Fi | Credits | golden |
| 3 | Shadow Guild | Thieves | Coins | combo |
| 4 | Dragonspire | Dragons | Scales | boss |
| 5 | Tidebound | Pirates | Doubloons | season |
| 6 | Ironforge Legacy | Dwarves | Ore | crit |
| 7 | Necropolis | Undead | Souls | golden |
| 8 | Starforge Frontier | Colonization | Starlight | combo |
| 9 | Feral Wilds | Druids | Essence | boss |
| 10 | Clockwork Realms | Steampunk | Cogs | season |
| 11 | Celestial Ascension | Angels | Divinity | crit |
| 12 | Abyssal Depths | Underwater | Pearls | golden |
| 13 | Frostbite Reach | Ice | Frost Shards | combo |
| 14 | Emberfall | Fire | Embers | boss |
| 15 | Pixel Paladins | Retro 8-bit | Bits | season |
| 16 | Neon Syndicate | Cyberpunk | Cred | crit |
| 17 | Wasteland Wanderers | Post-apocalypse | Scrap | golden |
| 18 | Mythic Olympus | Greek Myth | Ambrosia | combo |
| 19 | Samurai Dynasty | Feudal Japan | Ryo | boss |
| 20 | Wild West Frontier | Western | Dollars | season |
| 21 | Jade Dragon Sect | Wuxia | Qi | crit |
| 22 | Moonlit Coven | Witches | Moon Dust | golden |
| 23 | Elemental Nexus | Elementals | Mana Crystals | combo |
| 24 | Gladiator Arena | Arena | Glory | boss |
| 25 | Merchant Empire | Trade | Guilders | season |
| 26 | Beastmaster Ranch | Taming | Treats | crit |
| 27 | Mecha Legion | Mechs | Alloy | golden |
| 28 | Elven Canopy | Elves | Sap | combo |
| 29 | Dungeon Delvers | Dungeon Crawl | Loot | boss |
| 30 | Chrono Wardens | Time Magic | Chronons | season |

## Deploy
Deploys from branch `claude/great-rubin-z0y2hc` (the only branch used).
1. Repo Settings → Pages → Source: **GitHub Actions**.
2. Repo Settings → Environments → `github-pages` → allow branch `claude/great-rubin-z0y2hc`.
3. Every push to that branch publishes; or run the workflow manually from the Actions tab.
