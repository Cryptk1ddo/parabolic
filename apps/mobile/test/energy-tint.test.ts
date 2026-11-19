import { describe, expect, it } from 'vitest';
import { energyAt, energyColor, energyGradientStops, relativeEnergy } from '../src/components/day/energy-tint';

describe('energy tint', () => {
  it('maps the low, mid and peak of the day to steel, cobalt and ice', () => {
    expect(energyColor(0).toUpperCase()).toBe('#8799B4');
    expect(energyColor(0.5).toUpperCase()).toBe('#38A8FF');
    expect(energyColor(1).toUpperCase()).toBe('#9ADBFF');
  });

  it('is darker at a dip than at a peak', () => {
    const dip = energyColor(0.2);
    const peak = energyColor(0.9);
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    expect(lum(peak)).toBeGreaterThan(lum(dip));
  });

  it('pins asleep samples to the low end of the scale', () => {
    expect(relativeEnergy(80, 40, 80, true)).toBe(0);
    expect(relativeEnergy(80, 40, 80, false)).toBe(1);
    expect(relativeEnergy(40, 40, 80, false)).toBe(0);
  });

  it('places gradient stops along the gutter and closes 0 and 1', () => {
    const stops = energyGradientStops([
      { rel: 0, y: 50 },
      { rel: 1, y: 150 },
    ], 200);
    expect(stops[0]).toEqual({ offset: 0, color: energyColor(0) });
    expect(stops.some(s => s.offset === 0.25 && s.color === energyColor(0))).toBe(true);
    expect(stops.some(s => s.offset === 0.75 && s.color === energyColor(1))).toBe(true);
    expect(stops[stops.length - 1]).toEqual({ offset: 1, color: energyColor(1) });
  });

  it('interpolates the curve at a time between samples', () => {
    const points = [{ t: 0, value: 40 }, { t: 10, value: 60 }];
    expect(energyAt(points, 0)).toBe(40);
    expect(energyAt(points, 5)).toBe(50);
    expect(energyAt(points, 10)).toBe(60);
    expect(energyAt(points, 20)).toBe(60);
    expect(energyAt([], 0)).toBe(0);
  });
});
