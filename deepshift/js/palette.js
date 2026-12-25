(function () {
  'use strict';

  const DS = window.DS;

  // Dug space: the air in a mine cut open in daylight, not a night shaft. Dark
  // enough to read as a hole, warm enough that the whole section stays daylight.
  const VOID = '#33281c';

  // A desert gold mine at night, lit by the machine's own lamp. From the top
  // down: wind-blown sand and gravel, banded sandstone, basalt, then the quartz
  // reef the gold sits in, and deep granite under that.
  const STRATA = [
    // Lit sand is warm and bright, the rock in shadow is cool and dark, so the
    // three values - sand, rock, machine - never sit in the same range.
    // grain: facet size against the tile. sides: how many sides a facet has.
    // lit/shade: how hard the facets read. stripes: horizontal beds inside the bed.
    // Daylight removed the lamp that used to model the rock, so each bed now has
    // to carry its own value structure: big soft lumps in sand, flat bands in
    // sandstone, small sharp plates in basalt, long slabs in granite.
    { name: 'Sand and gravel', short: 'Sand', base: '#c39551', dark: '#7d5a2e', light: '#f0d094',
      grain: 1.4, sides: 6, lit: 0.36, shade: 0.46, stripes: 0 },
    { name: 'Banded sandstone', short: 'Sandstone', base: '#b06c33', dark: '#65391a', light: '#e5a967',
      grain: 1.05, sides: 6, lit: 0.32, shade: 0.42, stripes: 3 },
    { name: 'Basalt', short: 'Basalt', base: '#616672', dark: '#242830', light: '#a3a9b3',
      grain: 0.55, sides: 4, lit: 0.40, shade: 0.58, stripes: 0 },
    { name: 'Quartz reef', short: 'Reef', base: '#877f6e', dark: '#3a352c', light: '#d6cdb9',
      grain: 0.8, sides: 5, lit: 0.36, shade: 0.46, stripes: 0 },
    { name: 'Deep granite', short: 'Granite', base: '#514650', dark: '#221c23', light: '#9b8d99',
      grain: 1.7, sides: 5, lit: 0.34, shade: 0.50, stripes: 0 }
  ];

  const BAND = 24;   // rows per colour band, also the height of a mine level

  const ORE = { NONE: 0, COPPER: 1, IRON: 2, SILVER: 3, GOLD: 4, CRYSTAL: 5 };

  // Every seam is pale quartz; what makes the ore is the mineral in it, so the
  // seam colour is a washed version of the mineral and the flecks carry the
  // colour that has to read at a glance.
  const ORES = [
    // width: half thickness of the seam. halo: strength of the light around it.
    // Loud on purpose. Against brown earth a player has to see what is worth
    // digging from across the screen, so each ore is a different hue at full
    // strength, not a pale wash of the rock it sits in. The seam fields are the
    // colour the band itself is painted in.
    { name: 'Malachite', base: '#2fbf72', dark: '#0c3a24', light: '#8dffbe',
      seam: '#2fbf72', seamDark: '#0c3a24', seamLight: '#8dffbe', width: 4.2, halo: 0 },
    { name: 'Hematite', base: '#e0502a', dark: '#4a1206', light: '#ff9a6a',
      seam: '#e0502a', seamDark: '#4a1206', seamLight: '#ff9a6a', width: 4.8, halo: 0 },
    { name: 'Galena', base: '#cfd8e4', dark: '#2b3138', light: '#ffffff',
      seam: '#cfd8e4', seamDark: '#2b3138', seamLight: '#ffffff', width: 3.6, halo: 0 },
    { name: 'Gold', base: '#ffcc22', dark: '#5a3d00', light: '#fff6b0',
      seam: '#ffcc22', seamDark: '#5a3d00', seamLight: '#fff6b0', width: 4.2, halo: 0.1 },
    { name: 'Crystal', base: '#38e0e0', dark: '#084848', light: '#c8ffff',
      seam: '#38e0e0', seamDark: '#084848', seamLight: '#c8ffff', width: 4.4, halo: 0.16 }
  ];

  // Each column carries its own offset, so a bed contact is one ragged line that
  // runs across the mine instead of a staircase of tiles: the seam can then be
  // drawn where the contact actually is, not on the tile that happens to change.
  function bedOffset(c) { return DS.hash(c, 0, 90) * 1.6 - 0.8; }
  function strata(c, r) {
    const i = Math.floor((r + DS.topRow + bedOffset(c)) / BAND);
    return STRATA[DS.clamp(i, 0, STRATA.length - 1)];
  }
  // The first bed contact at or below row r in column c, as a fractional row.
  // Each column has its own, which is what makes the contact ragged.
  function bedRow(c, r) {
    const off = bedOffset(c), v = r + DS.topRow + off;
    return (Math.floor(v / BAND) + 1) * BAND - DS.topRow - off;
  }
  // The y, in this tile's own coordinates, where the bed below begins, or -1 when
  // this tile holds no contact.
  function bedContact(c, r) {
    const row = bedRow(c, r);
    return row > r && row <= r + 1 ? (row - r) : -1;
  }

  DS.VOID = VOID;
  DS.STRATA = STRATA;
  DS.BAND = BAND;
  DS.ORE = ORE;
  DS.ORES = ORES;
  DS.strata = strata;
  DS.bedContact = bedContact;
  DS.bedRow = bedRow;
})();
