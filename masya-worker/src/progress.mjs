import '../../demo/masya-economy.js';

const { cap, maxLevel, offlineMs, bonusMs, price, goods, garlands } = globalThis.MasyaEconomy;
const scale = 1000;
const maxMoney = cap * scale;
const tapsPerSecond = 20;
const tapBurst = 25;
export const maxEvents = 512;

export class InvalidProgress extends Error {}

function requireProgress(condition, reason) {
  if (!condition) throw new InvalidProgress(reason);
}

const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

export function initialState(now) {
  return {
    at: now,
    balance: 0,
    earned: 0,
    levels: goods.map(() => 0),
    localLevels: goods.map(() => null),
    boostUntil: 0,
    lastSolve: null,
    tapCredit: tapBurst * scale,
    limited: 0,
  };
}

function add(state, milli) {
  state.balance = Math.min(maxMoney, state.balance + milli);
  state.earned = Math.min(maxMoney, state.earned + milli);
}

function advance(state, at) {
  const elapsed = at - state.at;
  const start = at - Math.min(elapsed, offlineMs);
  const boosted = Math.max(0, Math.min(at, state.boostUntil) - start);
  const passive = goods.reduce((sum, item, i) => sum + item[3] * state.levels[i], 0);
  add(state, (at - start + boosted) * passive);
  state.tapCredit = Math.min(tapBurst * scale, state.tapCredit + elapsed * tapsPerSecond);
  state.at = at;
}

export function replay(snapshot, events, now) {
  requireProgress(Array.isArray(events) && integer(events.length, 1, maxEvents), 'batch');
  const state = structuredClone(snapshot);
  const previouslyLimited = state.limited;
  for (const event of events) {
    requireProgress(Array.isArray(event) && integer(event[0], state.at, now + 2000), 'time');
    const [at, type, value, extra] = event;
    advance(state, at);
    switch (type) {
      case 'c': {
        requireProgress(event.length === 3 && integer(value, 1, 1000), 'click');
        const taps = Math.min(value, Math.floor(state.tapCredit / scale));
        state.tapCredit -= taps * scale;
        state.limited = Math.min(Number.MAX_SAFE_INTEGER, state.limited + value - taps);
        const perClick = goods.reduce((sum, item, i) => sum + item[2] * state.levels[i], 1);
        add(state, taps * perClick * scale * (at < state.boostUntil ? 2 : 1));
        break;
      }
      case 'b': {
        requireProgress(event.length === 4 && integer(value, 0, goods.length - 1) &&
          integer(extra, state.levels[value], maxLevel - 1) &&
          (state.localLevels[value] === null || extra >= state.localLevels[value]), 'upgrade');
        const cost = price(goods[value][1], extra) * scale;
        state.localLevels[value] = extra + 1;
        if (state.balance >= cost) state.levels[value]++;
        state.balance = Math.max(0, state.balance - cost);
        break;
      }
      case 'g': {
        requireProgress(event.length === 4 && integer(value, 0, garlands.length - 1) &&
          integer(extra, 1, 31), 'garland');
        const [start, ...masks] = garlands[value];
        const board = masks.reduce((result, mask, i) => result ^ (extra & (1 << i) ? mask : 0), start);
        requireProgress(board === 31, 'garland');
        if (state.lastSolve === null || at - state.lastSolve >= 1000) {
          state.lastSolve = at;
          state.boostUntil = at + bonusMs;
        } else {
          state.limited = Math.min(Number.MAX_SAFE_INTEGER, state.limited + 1);
        }
        break;
      }
      case 'p':
        requireProgress(event.length === 2, 'checkpoint');
        break;
      default:
        throw new InvalidProgress('event');
    }
  }
  return { state, limited: state.limited > previouslyLimited, balance: Math.floor(state.balance / scale),
    totalEarned: Math.floor(state.earned / scale) };
}
