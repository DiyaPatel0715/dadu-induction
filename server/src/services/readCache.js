import { liveBus } from './eventBus.js';

/**
 * Tiny in-memory TTL cache for hot public read endpoints (schedule, events, stalls, happening-now).
 * Automatically invalidates on liveBus mutation events so updates stay fresh immediately.
 */
const store = new Map();

export async function getOrLoad(key, ttlMs, loader) {
  const now = Date.now();
  const hit = store.get(key);
  if (hit && hit.expiresAt > now) {
    return hit.value;
  }
  const value = await loader();
  store.set(key, { value, expiresAt: now + ttlMs });
  return value;
}

export function invalidatePrefix(prefix) {
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) store.delete(key);
  }
}

export function clearReadCache() {
  store.clear();
}

// Keep live updates strictly accurate whenever stalls, orders, events, bookings, or registrations mutate
liveBus.on('stalls', () => {
  invalidatePrefix('stalls:');
  invalidatePrefix('happening:');
});
liveBus.on('registration', () => {
  invalidatePrefix('events:');
  invalidatePrefix('schedule:');
  invalidatePrefix('happening:');
});
liveBus.on('live', (payload) => {
  if (payload?.type === 'booking' || payload?.type === 'event') {
    invalidatePrefix('schedule:');
    invalidatePrefix('events:');
    invalidatePrefix('happening:');
  }
  if (payload?.type === 'sale') {
    invalidatePrefix('happening:');
  }
});
