/* Per-world flavour for the run engines: words, layouts and goods that make the same
 * engine read and play differently in each world. Anything missing falls back to the
 * engine's own neutral default.
 */
(function () {
  'use strict';
  const good = (n, i, p) => ({ n, i, p });
  window.RUN_THEMES = {
    /* ---------- lane battle ---------- */
    eldoria: { lane: { skyA: '#3a2246', skyB: '#c07a3c', groundA: '#4a3826', groundB: '#120c08', motif: 'trees', castleHue: 42 } },
    necropolis: { lane: { skyA: '#12202a', skyB: '#3d6b52', groundA: '#2c332c', groundB: '#080b09', motif: 'graves', castleHue: 150 } },
    samurai: { lane: { skyA: '#2b1b2e', skyB: '#c2607a', groundA: '#3d2b28', groundB: '#140c0c', motif: 'torii', castleHue: 348 } },
    gladiator: { lane: { skyA: '#3a2a12', skyB: '#d9a05a', groundA: '#7a6038', groundB: '#241a0e', motif: 'columns', castleHue: 36 } },
    mechalegion: { lane: { skyA: '#0d1a26', skyB: '#3a7ea0', groundA: '#28313a', groundB: '#0a0d10', motif: 'pipes', castleHue: 198 } },
    olympus: { lane: { skyA: '#1d2740', skyB: '#a9c0e8', groundA: '#6a7080', groundB: '#1a1d24', motif: 'columns', castleHue: 214 } },

    /* ---------- tower defense: route layouts ---------- */
    voidwalkers: { td: { path: 0, won: 'SECTOR DEFENDED', lives: 'Hull Shields', groundA: '#0b1420', groundB: '#05080e', pathHue: 198, pathStyle: 'dots', deco: 'crates' } },
    starforge: { td: { path: 1, won: 'COLONY SECURED', lives: 'Dome Shielding', groundA: '#121a2c', groundB: '#070b14', pathHue: 42, pathStyle: 'dashes', deco: 'lamps' } },
    clockwork: { td: { path: 2, won: 'THE CITY STILL TICKS', lives: 'Brass Bulkheads', groundA: '#261b10', groundB: '#0d0904', pathHue: 34, pathStyle: 'solid', deco: 'crates' } },
    elvencanopy: { td: { path: 3, won: 'THE CANOPY STANDS', lives: 'Thornwall', groundA: '#12210f', groundB: '#060c05', pathHue: 122, pathStyle: 'dashes', deco: 'plants' } },
    frostbite: { td: { path: 1, won: 'THE HALL HOLDS', lives: 'Ice Ramparts', groundA: '#16222e', groundB: '#080d13', pathHue: 192, pathStyle: 'solid', deco: 'ice' } },

    /* ---------- dungeon crawl ---------- */
    shadowguild: { dungeon: { place: 'the vault', foes: 'guards', goldPerk: 'Fence Contacts',
      stone: { h: 222, s: 16, lt: 1 }, torch: '#ffcf85', deco: 'coins' } },
    dungeondelvers: { dungeon: { place: 'the dungeon', foes: 'monsters', goldPerk: 'Treasure Map',
      stone: { h: 30, s: 26, lt: 2 }, torch: '#ffa347', deco: 'dust' } },
    moonlitcoven: { dungeon: { place: 'the witch hunters\u2019 catacombs', foes: 'hunters', goldPerk: 'Scrying Coins',
      stone: { h: 282, s: 13, lt: 1 }, torch: '#c9b4ff', deco: 'motes' } },
    jadedragon: { dungeon: { place: 'the demon sect\u2019s tomb', foes: 'cultists', goldPerk: 'Spirit Jade Sense',
      stone: { h: 152, s: 22, lt: 0 }, torch: '#8ef0b0', deco: 'ash' } },
    abyssal: { dungeon: { place: 'the sunken trench', foes: 'deep things', goldPerk: 'Pearl Diver',
      stone: { h: 196, s: 28, lt: -1 }, torch: '#7fe3e0', deco: 'bubbles' } },

    /* ---------- arena survival ---------- */
    dragonspire: { arena: { floor: ['#3a1d12', '#0f0705'], grid: 'grid', deco: 'embers', dmg: 'Hotter Flames', speed: 'Swift Wings', hp: 'Thick Scales', orb: 'Orbiting Flame', magnet: 'Hoard Sense', nova: 'Fire Nova', train: 'Wing Training' } },
    emberfall: { arena: { floor: ['#2a1a16', '#0c0605'], grid: 'none', deco: 'ash', dmg: 'Stoke the Fire', orb: 'Circling Embers', nova: 'Eruption', train: 'Ashwalking' } },
    pixelpaladins: { arena: { floor: ['#1b2740', '#0a1020'], grid: 'tiles', deco: 'pixels', dmg: 'Power-Up', speed: 'Turbo Boots', hp: 'Extra Heart', orb: 'Orbiting Pixel', magnet: 'Coin Magnet', nova: 'Smart Bomb', train: 'Speedrun Practice' } },
    neonsyndicate: { arena: { floor: ['#160b24', '#08040f'], grid: 'neon', deco: 'rain', dmg: 'Overclock', speed: 'Reflex Boost', hp: 'Subdermal Armor', orb: 'Drone Escort', magnet: 'Data Siphon', nova: 'EMP Burst', train: 'Sprint Implants' } },
    elementalnexus: { arena: { floor: ['#14231f', '#060d0b'], grid: 'rings', deco: 'motes', dmg: 'Elemental Surge', orb: 'Orbiting Shard', nova: 'Nexus Pulse', train: 'Windstep' } },
    celestial: { arena: { floor: ['#2a2a3e', '#0d0d16'], grid: 'rays', deco: 'stars', dmg: 'Holy Fervor', speed: 'Swift Wings', hp: 'Blessed Plate', orb: 'Halo', magnet: 'Grace', nova: 'Divine Light', train: 'Wing Training' } },

    /* ---------- trade runs ---------- */
    tidebound: { trade: { tint: '#0a3a52', tintA: 0.4, air: 'salt' } },
    merchant: { trade: { tint: '#5a3a18', tintA: 0.42, air: 'dust',
      goods: [good('Grain', '🌾', 14), good('Cloth', '🧶', 40), good('Spices', '🌶️', 75), good('Salt', '🧂', 22), good('Jewels', '💎', 110)],
      ports: ['Amberfield', 'Silkmarket', 'Saltmere', 'Highgate', 'Riverbend', 'Goldspire'],
      vehicle: 'caravan', raider: 'Bandits', raiderIcon: '🗡️', hazard: ['🌪 SANDSTORM', 'A sandstorm tore at the wagons'], find: ['🪙 LOST CART', 'You found an abandoned cart'],
      hull: 'Wagons', gun: 'guard', crew: 'drovers', land: true } },
    wildwest: { trade: { tint: '#6b3410', tintA: 0.46, air: 'dust',
      goods: [good('Cattle', '🐄', 30), good('Whiskey', '🥃', 24), good('Gold dust', '✨', 90), good('Rifles', '🔫', 65), good('Lumber', '🪵', 12)],
      ports: ['Dusty Gulch', 'Silver Creek', 'Tombstone Flats', 'Redrock', 'Fort Laramie', 'Deadwood'],
      vehicle: 'caravan', raider: 'Outlaws', raiderIcon: '🤠', hazard: ['🌵 DUST STORM', 'A dust storm battered the wagon train'], find: ['💰 LOST STRONGBOX', 'You found a dropped strongbox'],
      hull: 'Wagons', gun: 'gunslinger', crew: 'hands', land: true } },
    wasteland: { trade: { tint: '#3c4a2a', tintA: 0.5, air: 'ash',
      goods: [good('Water', '💧', 18), good('Scrap', '🔩', 12), good('Fuel', '⛽', 45), good('Meds', '💊', 80), good('Ammo', '🧨', 55)],
      ports: ['Rust Haven', 'Oasis Nine', 'Scrapyard', 'Vault City', 'Dustbowl', 'Neon Ruins'],
      vehicle: 'caravan', raider: 'Raiders', raiderIcon: '💀', hazard: ['☢ RAD STORM', 'A radiation storm scoured the convoy'], find: ['📦 SUPPLY CACHE', 'You dug up a pre-war cache'],
      hull: 'Armor', gun: 'turret', crew: 'scavs', land: true } },
    beastmaster: { trade: { tint: '#3a4a1e', tintA: 0.4, air: 'pollen',
      goods: [good('Eggs', '🥚', 10), good('Feed', '🌾', 16), good('Wool', '🧶', 30), good('Griffin feathers', '🪶', 70), good('Unicorn hair', '🦄', 115)],
      ports: ['Meadowfold', 'Griffin Roost', 'Stablewick', 'Raptor Ridge', 'Moonpasture', 'Dragonhold'],
      vehicle: 'caravan', raider: 'Poachers', raiderIcon: '🏹', hazard: ['⛈ STAMPEDE', 'A stampede scattered the herd'], find: ['🐣 STRAY BEAST', 'A stray beast joined the herd'],
      hull: 'Herd', gun: 'hound', crew: 'tamers', land: true } },

    /* ---------- endless siege ---------- */
    ironforge: { siege: { tint: '#3a1a0e', tintA: 0.45, roadHue: 26, deco: 'sparks', core: 'the Forge', research: ['Hotter forge', 'Bellows', 'Vault'] } },
    feralwilds: { siege: { layout: 1, tint: '#16301a', tintA: 0.45, roadHue: 104, deco: 'leaves', core: 'the World Tree', research: ['Wild Growth', 'Quickening', 'Seed Bank'] } },
    chronowardens: { siege: { layout: 2, tint: '#241a3e', tintA: 0.48, roadHue: 268, deco: 'motes', core: 'the Paradox Engine', research: ['Time Dilation', 'Haste', 'Temporal Interest'] } }
  };
  /** Theme section for a world, e.g. theme('merchant', 'trade'); always returns an object. */
  window.runTheme = (id, section) => ((window.RUN_THEMES[id] || {})[section]) || {};
})();
