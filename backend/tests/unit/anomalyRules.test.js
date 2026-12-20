// Unit tests for the three anomaly rules (spec §3.3, §9.1).
// The rules are pure functions: they take a gym's current state and return
// 'trigger', 'resolve' or null (no change). No database is involved.
const {
  checkZeroCheckins, checkCapacity, checkRevenueDrop, evaluate, describe: describeAnomaly,
} = require('../../src/services/anomalyService');

// A gym state with sensible defaults; each test overrides only what it checks.
const gymState = (overrides = {}) => ({
  id: 'gym-1',
  name: 'WTF Gyms — Test',
  status: 'active',
  capacity: 100,
  occupancy: 50,
  minutes_open: 300, // opened 5 hours ago
  before_close: true,
  minutes_since_checkin: 10,
  today_revenue: 10000,
  last_week_revenue: 10000,
  ...overrides,
});

describe('zero_checkins', () => {
  test('fires when an open, active gym has had no check-in for 2+ hours', () => {
    expect(checkZeroCheckins(gymState({ minutes_since_checkin: 135 }))).toBe('trigger');
  });

  test('fires when the gym has never had a check-in', () => {
    expect(checkZeroCheckins(gymState({ minutes_since_checkin: null }))).toBe('trigger');
  });

  test('does not fire in the first 2 hours after opening', () => {
    expect(checkZeroCheckins(gymState({ minutes_since_checkin: 500, minutes_open: 60 }))).toBeNull();
  });

  test('does not fire after closing time or for an inactive gym', () => {
    expect(checkZeroCheckins(gymState({ minutes_since_checkin: 500, before_close: false }))).toBeNull();
    expect(checkZeroCheckins(gymState({ minutes_since_checkin: 500, status: 'maintenance' }))).toBeNull();
  });

  test('auto-resolves as soon as a check-in is recorded', () => {
    expect(checkZeroCheckins(gymState({ minutes_since_checkin: 1 }))).toBe('resolve');
  });
});

describe('capacity_breach', () => {
  test('fires when occupancy is above 90% of capacity', () => {
    expect(checkCapacity(gymState({ occupancy: 91 }))).toBe('trigger');
  });

  test('does not fire at exactly 90%', () => {
    expect(checkCapacity(gymState({ occupancy: 90 }))).toBeNull();
  });

  test('auto-resolves when occupancy drops below 85%', () => {
    expect(checkCapacity(gymState({ occupancy: 84 }))).toBe('resolve');
  });

  test('makes no change between 85% and 90%, so it does not flicker', () => {
    expect(checkCapacity(gymState({ occupancy: 87 }))).toBeNull();
  });
});

describe('revenue_drop', () => {
  test('fires when today is 30% or more below the same day last week', () => {
    expect(checkRevenueDrop(gymState({ today_revenue: 7000 }))).toBe('trigger');
    expect(checkRevenueDrop(gymState({ today_revenue: 1499, last_week_revenue: 24990 }))).toBe('trigger');
  });

  test('auto-resolves once revenue is back within 20% of last week', () => {
    expect(checkRevenueDrop(gymState({ today_revenue: 8000 }))).toBe('resolve');
  });

  test('makes no change between a 20% and a 30% drop', () => {
    expect(checkRevenueDrop(gymState({ today_revenue: 7500 }))).toBeNull();
  });

  test('resolves when there was no revenue last week to compare with', () => {
    expect(checkRevenueDrop(gymState({ today_revenue: 0, last_week_revenue: 0 }))).toBe('resolve');
  });
});

describe('evaluate (all rules, all gyms)', () => {
  test('collects new anomalies and cleared ones across gyms', () => {
    const busy = gymState({ id: 'busy', occupancy: 95 });
    const calm = gymState({ id: 'calm', occupancy: 40 });
    const { triggers, resolves } = evaluate([busy, calm]);

    const key = ({ gym, type }) => `${gym.id}:${type}`;
    expect(triggers.map(key)).toEqual(['busy:capacity_breach']);
    expect(resolves.map(key)).toEqual(expect.arrayContaining([
      'calm:capacity_breach', 'busy:zero_checkins', 'calm:revenue_drop',
    ]));
  });

  test('writes a readable message for each anomaly type', () => {
    const gym = gymState({ occupancy: 93, minutes_since_checkin: 150, today_revenue: 1499, last_week_revenue: 24990 });
    expect(describeAnomaly('capacity_breach', gym)).toMatch(/93%/);
    expect(describeAnomaly('zero_checkins', gym)).toMatch(/check-in/i);
    expect(describeAnomaly('revenue_drop', gym)).toMatch(/last week/);
  });
});
