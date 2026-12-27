'use strict';

globalThis.MasyaEconomy = Object.freeze({
  cap: 1e12,
  maxLevel: 25,
  offlineMs: 4 * 3600 * 1000,
  bonusMs: 60_000,
  price: (base, level) => Math.ceil(base * Math.pow(1.53, level)),
  goods: Object.freeze([
    ['ear', 8, 1, 0],
    ['bed', 30, 0, 1],
    ['brush', 48, 4, 0],
    ['toy', 145, 0, 5],
    ['snack', 220, 13, 0],
    ['feeder', 480, 0, 18],
    ['palace', 1350, 0, 55],
    ['broadcast', 2350, 65, 0],
  ].map(Object.freeze)),
  garlands: Object.freeze([
    [27, 15, 26, 6, 13, 29],
    [4, 21, 10, 13, 15, 28],
    [30, 25, 11, 7, 14, 29],
    [11, 19, 23, 30, 29, 22],
    [26, 15, 11, 28, 12, 30],
    [18, 5, 19, 12, 28, 29],
    [21, 25, 15, 30, 12, 23],
    [8, 5, 7, 15, 11, 22],
    [28, 25, 15, 20, 29, 28],
    [22, 7, 23, 22, 27, 19],
  ].map(Object.freeze)),
});
