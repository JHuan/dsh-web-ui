/**
 * End-to-end encryption for the mobile data channel: AES-256-GCM over the
 * shared `/m/api` transport. A single key (hex-encoded, 32 bytes) is minted
 * on the host at pairing time and delivered to the phone inside the pairing
 * URL's fragment (`#key=…`, which browsers never send to the server), so no
 * intermediate node — Cloudflare's edge, a LAN observer, a reverse proxy —
 * can read the traffic.
 *
 * The same module runs in the host (Node) and the phone (browser bundle):
 * `@noble/ciphers` is a pure-JS AES-GCM implementation that does not rely on
 * Web Crypto, so it also works on plain-HTTP LAN origins (where
 * `crypto.subtle` is unavailable because the page is not a secure context).
 */

import { gcm } from '@noble/ciphers/aes'
import { bytesToHex, bytesToUtf8, hexToBytes, utf8ToBytes } from '@noble/ciphers/utils'
import { randomBytes } from '@noble/ciphers/webcrypto'

/** AES key length (bytes): AES-256. */
const KEY_BYTES = 32
/** GCM nonce length (bytes): the standard 96-bit nonce. */
const NONCE_BYTES = 12

/** Generate a fresh AES-256 key, hex-encoded (64 chars). */
export function generateKey(): string {
  return bytesToHex(randomBytes(KEY_BYTES))
}

/**
 * Encrypt one UTF-8 string under a hex key. The wire form is a single hex
 * string — `nonce(24 hex) || ciphertext+tag` — with the random nonce
 * prefixed so each frame is independently decryptable and nonce reuse is
 * impossible.
 * @param keyHex - the 64-char hex key.
 * @param plaintext - the UTF-8 plaintext.
 * @returns the hex-encoded nonce+ciphertext.
 */
export function encryptText(keyHex: string, plaintext: string): string {
  const nonce = randomBytes(NONCE_BYTES)
  const ciphertext = gcm(hexToBytes(keyHex), nonce).encrypt(utf8ToBytes(plaintext))
  return bytesToHex(nonce) + bytesToHex(ciphertext)
}

/**
 * Decrypt one hex-encoded `nonce+ciphertext` payload under a hex key.
 * @param keyHex - the 64-char hex key.
 * @param payload - the hex-encoded nonce+ciphertext.
 * @returns the UTF-8 plaintext.
 */
export function decryptText(keyHex: string, payload: string): string {
  const nonce = hexToBytes(payload.slice(0, NONCE_BYTES * 2))
  const ciphertext = hexToBytes(payload.slice(NONCE_BYTES * 2))
  return bytesToUtf8(gcm(hexToBytes(keyHex), nonce).decrypt(ciphertext))
}
