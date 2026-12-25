// Version 1. A separate random 96-bit IV prefixes every AES-GCM ciphertext.
const utf8 = new TextEncoder();
export const encode64 = (data: Uint8Array) => btoa(String.fromCharCode(...data));
export const decode64 = (s: string) => Uint8Array.from(atob(s), (v) => v.charCodeAt(0));
export const decodeText = (data: ArrayBuffer) => new TextDecoder('utf-8', { fatal: true }).decode(data);

export async function derive(passphrase: string, salt: string) {
  const input = utf8.encode(passphrase);
  try {
    const material = await crypto.subtle.importKey('raw', input, 'PBKDF2', false, ['deriveKey']);
    return await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: decode64(salt), iterations: 600000, hash: 'SHA-256' },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  } finally {
    input.fill(0);
  }
}
function params(iv: Uint8Array<ArrayBuffer>, context: string) {
  return {
    name: 'AES-GCM',
    iv,
    additionalData: utf8.encode('CloudVault/v1/' + context),
    tagLength: 128,
  };
}
export async function seal(key: CryptoKey, data: ArrayBuffer, context: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt(params(iv, context), key, data);
  const out = new Uint8Array(12 + bytes.byteLength);
  out.set(iv);
  out.set(new Uint8Array(bytes), 12);
  return out;
}
export function openSealed(key: CryptoKey, data: Uint8Array<ArrayBuffer>, context: string) {
  if (data.length < 28) throw Error('Incomplete ciphertext.');
  return crypto.subtle.decrypt(params(data.slice(0, 12), context), key, data.subarray(12));
}
export async function sealText(key: CryptoKey, text: string, context: string) {
  return encode64(await seal(key, utf8.encode(text).buffer, context));
}
export async function openText(key: CryptoKey, text: string, context: string) {
  return decodeText(await openSealed(key, decode64(text), context));
}
