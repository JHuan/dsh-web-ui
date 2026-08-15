/** AES-GCM E2E crypto: round-trip, nonce freshness, tamper rejection, hash parse. */
import { describe, expect, it } from 'vitest'
import { decryptText, encryptText, generateKey } from '../src/e2e.ts'
import { readKeyFromHash } from '../src/e2e-key.ts'

describe('e2e AES-GCM', () => {
  it('generates a 64-char hex key', () => {
    expect(generateKey()).toMatch(/^[0-9a-f]{64}$/)
  })

  it('round-trips plaintext through encrypt/decrypt', () => {
    const key = generateKey()
    const plaintext = JSON.stringify({ type: 'server-response', rpcId: 'r1', result: { ok: true, value: { items: [] } } })
    expect(decryptText(key, encryptText(key, plaintext))).toBe(plaintext)
  })

  it('mints a fresh nonce per encryption (ciphertexts differ)', () => {
    const key = generateKey()
    expect(encryptText(key, 'same')).not.toBe(encryptText(key, 'same'))
  })

  it('rejects tampered ciphertext', () => {
    const key = generateKey()
    const ciphertext = encryptText(key, 'secret')
    const tampered = `${ciphertext.slice(0, -1)}${ciphertext.endsWith('0') ? '1' : '0'}`
    expect(() => decryptText(key, tampered)).toThrow()
  })
})

describe('readKeyFromHash', () => {
  it('parses the key parameter with or without the leading #', () => {
    expect(readKeyFromHash('#key=abc123')).toBe('abc123')
    expect(readKeyFromHash('key=abc123')).toBe('abc123')
    expect(readKeyFromHash('#foo=bar&key=abc123')).toBe('abc123')
    expect(readKeyFromHash('')).toBeUndefined()
    expect(readKeyFromHash('#key=')).toBeUndefined()
  })
})
