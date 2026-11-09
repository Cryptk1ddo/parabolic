/**
 * In-memory implementations of the integration contracts.
 * Used by tests and by the app before native integrations exist.
 */
import type {
  CalendarInfo, CalendarProvider, FixedEvent, HealthMetric, HealthPermission, HealthProvider, HealthSample, Id, NightDetail, NightRead,
  PermissionState, ProviderAvailability, Repository, TimeRange,
} from '@parabolic/shared';

export class MockHealthProvider implements HealthProvider {
  readonly id = 'mock-health';
  private granted = new Set<HealthMetric>();
  constructor(
    private samples: HealthSample[],
    private opts: { availability?: ProviderAvailability; grantOnRequest?: HealthMetric[] | 'all'; nights?: NightDetail[] } = {},
  ) {}

  async availability() {
    return this.opts.availability ?? 'available';
  }
  async permissions(metrics: HealthMetric[]): Promise<HealthPermission[]> {
    return metrics.map(metric => ({ metric, state: this.granted.has(metric) ? 'granted' : 'not_determined' }));
  }
  async requestPermissions(metrics: HealthMetric[]): Promise<HealthPermission[]> {
    const allow = this.opts.grantOnRequest ?? 'all';
    for (const m of metrics) if (allow === 'all' || allow.includes(m)) this.granted.add(m);
    return metrics.map(metric => ({ metric, state: this.granted.has(metric) ? 'granted' : 'denied' }));
  }
  async read(metric: HealthMetric, range: TimeRange): Promise<HealthSample[]> {
    // Contract: a metric without permission returns empty, never throws.
    if (!this.granted.has(metric)) return [];
    return this.samples.filter(s => s.metric === metric && s.end > range.start && s.start < range.end);
  }
  /** Contract: a night it has no detail for, or one without permission, is `unavailable`. */
  async readNightDetail(night: TimeRange): Promise<NightRead> {
    const detail = this.opts.nights?.find(n => n.start === night.start && n.end === night.end);
    return detail && this.granted.has('sleep_duration') ? { status: 'ok', detail } : { status: 'unavailable' };
  }
}

export class MockCalendarProvider implements CalendarProvider {
  readonly id = 'mock-calendar';
  private state: PermissionState = 'not_determined';
  constructor(private eventsList: FixedEvent[], private calendars: CalendarInfo[] = [{ id: 'demo', title: 'Personal', enabled: true }]) {}
  async permission() {
    return this.state;
  }
  async requestPermission() {
    this.state = 'granted';
    return this.state;
  }
  async listCalendars() {
    return this.state === 'granted' ? this.calendars : [];
  }
  async events(range: TimeRange, calendarIds: Id[]): Promise<FixedEvent[]> {
    if (this.state !== 'granted') return [];
    return this.eventsList.filter(e => e.end > range.start && e.start < range.end && (!e.calendarId || calendarIds.includes(e.calendarId)));
  }
}

// JSON clone: works on Hermes, where structuredClone may be missing. Domain types are plain JSON.
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export class MemoryRepository<T extends { id: Id }> implements Repository<T> {
  private items = new Map<Id, T>();
  constructor(seed: T[] = []) {
    for (const s of seed) this.items.set(s.id, clone(s));
  }
  async list() {
    return [...this.items.values()].map(v => clone(v));
  }
  async get(id: Id) {
    const v = this.items.get(id);
    return v ? clone(v) : undefined;
  }
  async upsert(item: T) {
    this.items.set(item.id, clone(item));
  }
  async remove(id: Id) {
    this.items.delete(id);
  }
}
