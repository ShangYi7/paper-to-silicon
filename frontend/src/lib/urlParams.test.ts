import { describe, expect, it } from 'vitest';
import { paramNotices, parseSpeed, replaySpeed } from './urlParams';

describe('parseSpeed', () => {
  it('defaults to 1 when missing', () => {
    expect(parseSpeed(null)).toBe(1);
    expect(parseSpeed('')).toBe(1);
  });
  it('rejects zero, negative and non-numbers', () => {
    expect(parseSpeed('-5')).toBeUndefined();
    expect(parseSpeed('0')).toBeUndefined();
    expect(parseSpeed('fast')).toBeUndefined();
    expect(parseSpeed('Infinity')).toBeUndefined();
  });
  it('clamps very large and very small values', () => {
    expect(parseSpeed('1000')).toBe(8);
    expect(parseSpeed('0.01')).toBe(0.25);
    expect(parseSpeed('2')).toBe(2);
  });
  it('replaySpeed falls back to 1 for invalid input', () => {
    expect(replaySpeed('?speed=-5')).toBe(1);
    expect(replaySpeed('?speed=1000')).toBe(8);
  });
});

describe('paramNotices', () => {
  it('is empty for valid params', () => {
    expect(paramNotices('?example=traffic_light&theme=dark&speed=2')).toEqual([]);
  });
  it('flags an unknown example, theme and bad speed', () => {
    const n = paramNotices('?example=nope&theme=purple&speed=-5');
    expect(n).toHaveLength(3);
    expect(n[0]).toContain('nope');
    expect(n[1]).toContain('purple');
    expect(n[2]).toContain('-5');
  });
  it('explains a clamped speed', () => {
    expect(paramNotices('?speed=1000')[0]).toContain('8x');
  });
  it('does not treat inherited object keys as examples', () => {
    expect(paramNotices('?example=toString')).toHaveLength(1);
  });
});
