import { useEffect, useState } from 'react';

/**
 * Like useState, but remembers the value in the browser (localStorage) so it
 * survives a reload. Used for small preferences such as °F/°C.
 */
export function useStoredState<T extends string>(key: string, initial: T, allowed: readonly T[]) {
  const [value, setValue] = useState<T>(() => {
    try {
      const stored = window.localStorage.getItem(key) as T | null;
      return stored && allowed.includes(stored) ? stored : initial;
    } catch {
      return initial; // storage can be blocked, e.g. in private windows
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // ignore: the preference just won't be remembered
    }
  }, [key, value]);

  return [value, setValue] as const;
}
