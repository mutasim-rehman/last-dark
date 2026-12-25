// Worlds. Each one is a difficulty level with its own ground, sky and rules.
// rule: burn = seconds of open day to burn up, night = radius of the dark in degrees
//       (at the start, at the eclipse), pace = how fast the night runs, umbra = size of the last shadow.
// land: what the planet is made of. pal: every colour the shaders use.
export const WORLDS = [
  {
    id: 0, name: 'Lumen', level: 'Easy', note: 'A wide night, a slow burn and stones everywhere.',
    rule: { burn: 7.0, night: [52, 19], pace: 0.9, umbra: 1.25 },
    land: { seed: 41017, shift: [13.3, -7.1, 4.6], swell: 17, ridge: 9, grit: 1.4, dune: 5.2, craters: 16, pit: 0.7, clusters: 36, loners: 130, tall: 0.9, flora: 1 },
    sun: 0.82,
    pal: {
      dayLo: [.60, .47, .60], dayHi: [.90, .79, .84], slope: [.40, .23, .50], ngtA: [.42, .28, .52], ngtB: [.52, .36, .34],
      tintA: [.62, .10, .42], tintB: [.62, .36, .06], floraC: [.25, 1.15, 1.45], burn: [2.5, .62, .08], roadGlow: [1., .40, .78],
      sunLow: [2.3, 1.0, .42], sunHigh: [2.6, 2.25, 1.65], ambLow: [.17, .10, .21], ambHigh: [.27, .24, .37], nightAmb: [.085, .06, .13],
      fogNight: [.017, .010, .030], fogDay: [.42, .25, .36], fogSun: [1.35, .82, .48], skyLow: [1.0, .52, .42], skyHigh: [.19, .15, .36],
      deep: [.012, .007, .026], aurB: [.08, .30, .58], sunDark: [2.4, .85, .16], sunHot: [6.4, 4.9, 2.5], airNight: [.20, .09, .34],
    },
  },
  {
    id: 1, name: 'Meridian', level: 'Normal', note: 'The night keeps moving. So should you.',
    rule: { burn: 5.2, night: [46, 15], pace: 1, umbra: 1 },
    land: { seed: 90210, shift: [0, 0, 0], swell: 26, ridge: 24, grit: 2.6, dune: 4.2, craters: 34, pit: 1, clusters: 26, loners: 90, tall: 1, flora: 1 },
    sun: 1,
    pal: {
      dayLo: [.80, .50, .29], dayHi: [.93, .76, .55], slope: [.56, .21, .12], ngtA: [.20, .42, .50], ngtB: [.42, .36, .60],
      tintA: [.03, .42, .36], tintB: [.20, .16, .72], floraC: [1.5, .30, .75], burn: [2.6, .42, .05], roadGlow: [1., .52, .16],
      sunLow: [2.7, .66, .13], sunHigh: [2.9, 2.0, 1.15], ambLow: [.20, .07, .11], ambHigh: [.30, .20, .27], nightAmb: [.05, .095, .135],
      fogNight: [.008, .018, .032], fogDay: [.50, .17, .12], fogSun: [1.5, .66, .26], skyLow: [1.15, .44, .17], skyHigh: [.20, .11, .20],
      deep: [.006, .013, .026], aurB: [.30, .08, .50], sunDark: [2.6, .42, .04], sunHot: [7., 3.6, 1.15], airNight: [.05, .22, .34],
    },
  },
  {
    id: 2, name: 'Cinder', level: 'Hard', note: 'A red giant, a small night and little shade.',
    rule: { burn: 3.9, night: [40, 12.5], pace: 1.1, umbra: 0.86 },
    land: { seed: 66601, shift: [-9.4, 21.7, 8.2], swell: 30, ridge: 29, grit: 4.2, dune: 1.6, craters: 46, pit: 1.35, clusters: 15, loners: 46, tall: 1.35, flora: 0.3 },
    sun: 1.5,
    pal: {
      dayLo: [.33, .15, .12], dayHi: [.62, .33, .25], slope: [.19, .065, .055], ngtA: [.16, .22, .36], ngtB: [.30, .34, .50],
      tintA: [.07, .26, .95], tintB: [.46, .56, .92], floraC: [1.6, 1.25, .45], burn: [3.0, .28, .04], roadGlow: [.42, .72, 1.3],
      sunLow: [3.0, .36, .07], sunHigh: [3.2, 1.3, .5], ambLow: [.22, .04, .05], ambHigh: [.34, .13, .12], nightAmb: [.035, .06, .125],
      fogNight: [.004, .010, .028], fogDay: [.55, .10, .07], fogSun: [1.7, .40, .13], skyLow: [1.3, .21, .08], skyHigh: [.22, .04, .07],
      deep: [.004, .006, .017], aurB: [.50, .08, .12], sunDark: [1.9, .11, .02], sunHot: [6.5, 1.8, .42], airNight: [.04, .10, .36],
    },
  },
];
export const DEFAULT_WORLD = 1;
export const worldOf = (id) => WORLDS[id] ?? WORLDS[DEFAULT_WORLD];
export const PAL_KEYS = Object.keys(WORLDS[DEFAULT_WORLD].pal);
