import { useSyncExternalStore } from 'react';

const KEY = 'soko_general_preferences';
const EVENT = 'soko:general-preferences-changed';
export interface GeneralPreferences {
  phoneNotifications: boolean;
  messagePreviews: boolean;
  notificationDuration: number;
}
export const DEFAULT_PREFERENCES: GeneralPreferences = {
  phoneNotifications: true,
  messagePreviews: true,
  notificationDuration: 0,
};
let cachedRaw: string | null | undefined;
let cached = DEFAULT_PREFERENCES;
export function getGeneralPreferences(): GeneralPreferences {
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch {}
  if (raw === cachedRaw) return cached;
  cachedRaw = raw;
  let value: Partial<GeneralPreferences> = {};
  try { value = JSON.parse(raw || '{}') || {}; } catch {}
  cached = {
    phoneNotifications: typeof value.phoneNotifications === 'boolean' ? value.phoneNotifications : true,
    messagePreviews: typeof value.messagePreviews === 'boolean' ? value.messagePreviews : true,
    notificationDuration: [0, 5000, 10000, 20000].includes(value.notificationDuration as number) ? value.notificationDuration! : 0,
  };
  return cached;
}
export function saveGeneralPreferences(patch: Partial<GeneralPreferences>) {
  localStorage.setItem(KEY, JSON.stringify({ ...getGeneralPreferences(), ...patch }));
  window.dispatchEvent(new Event(EVENT));
}
function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY || event.key === null) listener();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(EVENT, listener);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(EVENT, listener);
  };
}
export function useGeneralPreferences() {
  return useSyncExternalStore(subscribe, getGeneralPreferences, () => DEFAULT_PREFERENCES);
}
