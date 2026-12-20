// Unit tests for the simulator's planning logic (spec §3.4, §9.1).
// planTick() decides what happens in one 2-second tick, without touching the
// database. A seeded random generator makes every run give the same numbers.
const { trafficLevel, planTick, pickWeighted } = require('../../src/services/simulatorService');

// Small seeded random generator (mulberry32), so results are repeatable.
function seededRandom(seed = 42) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const at = (hour, minute = 0) => new Date(2026, 0, 5, hour, minute); // a Monday, local time
const GYMS = [{ id: 'big', capacity: 300 }, { id: 'small', capacity: 100 }];

// Total check-ins over many empty-gym ticks at one time of day.
function checkinsAt(hour, { speed = 1, ticks = 2000 } = {}) {
  const rand = seededRandom();
  let total = 0;
  for (let i = 0; i < ticks; i += 1) {
    total += planTick({ now: at(hour), speed, gyms: GYMS, occupancy: {}, rand }).checkinGymIds.length;
  }
  return total;
}

describe('traffic pattern', () => {
  test('morning (6-9am) and evening (5-8pm) are busier than midday', () => {
    expect(trafficLevel(at(8))).toBeGreaterThan(trafficLevel(at(13)));
    expect(trafficLevel(at(18))).toBeGreaterThan(trafficLevel(at(13)));
  });

  test('overnight traffic is minimal', () => {
    expect(trafficLevel(at(2))).toBeLessThanOrEqual(0.05);
    expect(trafficLevel(at(23, 30))).toBeLessThanOrEqual(0.05);
  });
});

describe('planTick: check-in distribution', () => {
  test('generates more check-ins at peak hours than midday, and almost none overnight', () => {
    const morning = checkinsAt(8);
    const evening = checkinsAt(18);
    const midday = checkinsAt(14);
    const night = checkinsAt(2);

    expect(morning).toBeGreaterThan(midday * 2);
    expect(evening).toBeGreaterThan(midday * 2);
    expect(night).toBeLessThan(midday / 2);
  });

  test('speed 10x generates about ten times the check-ins of 1x', () => {
    const ratio = checkinsAt(8, { speed: 10, ticks: 500 }) / checkinsAt(8, { ticks: 500 });
    expect(ratio).toBeGreaterThan(8);
    expect(ratio).toBeLessThan(12);
  });

  test('sends no check-ins to a gym already at its target occupancy', () => {
    const rand = seededRandom();
    const full = { big: 300, small: 0 };
    for (let i = 0; i < 200; i += 1) {
      const { checkinGymIds } = planTick({ now: at(8), speed: 10, gyms: GYMS, occupancy: full, rand });
      expect(checkinGymIds).not.toContain('big');
    }
  });

  test('the first tick after Start always has at least one check-in', () => {
    const rand = () => 0; // worst case: random counts round down to zero
    const { checkinGymIds } = planTick({ now: at(3), speed: 1, gyms: GYMS, occupancy: {}, first: true, rand });
    expect(checkinGymIds.length).toBeGreaterThanOrEqual(1);
  });

  test('the check-out limit per tick grows with speed', () => {
    const plan = (speed) => planTick({ now: at(8), speed, gyms: GYMS, occupancy: {}, rand: seededRandom() });
    expect(plan(10).checkoutLimit).toBe(plan(1).checkoutLimit * 10);
  });
});

describe('pickWeighted', () => {
  test('picks items in proportion to their weight', () => {
    const rand = seededRandom();
    let big = 0;
    for (let i = 0; i < 4000; i += 1) {
      if (pickWeighted(GYMS, (g) => g.capacity, rand).id === 'big') big += 1;
    }
    expect(big / 4000).toBeCloseTo(0.75, 1); // 300 / (300 + 100)
  });

  test('returns null when every weight is zero', () => {
    expect(pickWeighted(GYMS, () => 0, Math.random)).toBeNull();
  });
});
