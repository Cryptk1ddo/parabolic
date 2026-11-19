import { describe, expect, it } from 'vitest';
import { sheetOpenDetents } from '../src/components/sheet-detents';

describe('sheetOpenDetents', () => {
  it('keeps the previous formSheet heights for each modal route', () => {
    expect(sheetOpenDetents('/task/abc')).toEqual(['70%', '100%']);
    expect(sheetOpenDetents('/task-edit')).toEqual(['90%', '100%']);
    expect(sheetOpenDetents('/task-done')).toEqual(['50%', '100%']);
    expect(sheetOpenDetents('/event')).toEqual(['90%', '100%']);
    expect(sheetOpenDetents('/calendar-event')).toEqual(['75%', '100%']);
    expect(sheetOpenDetents('/capture')).toEqual(['75%', '100%']);
    expect(sheetOpenDetents('/check-in')).toEqual(['85%', '100%']);
    expect(sheetOpenDetents('/deadline-conflict')).toEqual(['75%', '100%']);
    expect(sheetOpenDetents('/weather-city')).toEqual(['75%', '100%']);
    expect(sheetOpenDetents('/delegate-brief')).toEqual(['85%', '100%']);
    expect(sheetOpenDetents('/goal-new')).toEqual(['90%', '100%']);
    expect(sheetOpenDetents('/plan/xyz')).toEqual(['90%', '100%']);
    expect(sheetOpenDetents('/holding/decision/1')).toEqual(['90%', '100%']);
  });
});
