/**
 * The phone-side key store: the E2E key rides the pairing URL fragment
 * (`#key=…`, never sent to the server), then persists to localStorage so the
 * mobile bundle can encrypt every `/m/api` frame without re-reading the URL.
 * The parse helper is pure (usable in Node tests); the store helpers tolerate
 * a missing localStorage (Node/jsdom).
 */

/** localStorage slot holding the current E2E key. */
export const E2E_KEY_STORAGE = 'dsh-remote-e2e-key'

/**
 * Read the `key` parameter out of a URL fragment.
 * @param hash - the location.hash value (leading `#` optional).
 * @returns the hex key, or undefined when absent/empty.
 */
export function readKeyFromHash(hash: string): string | undefined {
  const fragment = hash.startsWith('#') ? hash.slice(1) : hash
  if (fragment === '') return undefined
  const key = new URLSearchParams(fragment).get('key')
  return key !== null && key !== '' ? key : undefined
}

/** Load the persisted E2E key (undefined when none or no localStorage). */
export function loadKey(): string | undefined {
  try {
    const value = localStorage.getItem(E2E_KEY_STORAGE)
    return value !== null && value !== '' ? value : undefined
  } catch {
    return undefined
  }
}

/** Persist the E2E key (no-op when localStorage is unavailable). */
export function saveKey(key: string): void {
  try {
    localStorage.setItem(E2E_KEY_STORAGE, key)
  } catch {
    // Ignore: private-mode storage quotas can reject writes; the URL fragment
    // still carries the key for this session's boot.
  }
}
