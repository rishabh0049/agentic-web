import { canonicalize } from './canonical.ts';

/** ECDSA P-256 with SHA-256, the signature scheme every current browser supports. */
export interface PublicKeyJwk {
  kty: 'EC';
  crv: 'P-256';
  x: string;
  y: string;
}

export interface PrivateKeyJwk extends PublicKeyJwk {
  d: string;
}

const KEY_ALGORITHM = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const SIGN_ALGORITHM = { name: 'ECDSA', hash: 'SHA-256' } as const;

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return `sha256-${toBase64Url(new Uint8Array(digest))}`;
}

export function publicPart(key: PublicKeyJwk): PublicKeyJwk {
  return { kty: 'EC', crv: 'P-256', x: key.x, y: key.y };
}

export function samePublicKey(a: PublicKeyJwk, b: PublicKeyJwk): boolean {
  return a.x === b.x && a.y === b.y;
}

/** RFC 7638 style thumbprint: a short, stable name for a public key. */
export function keyFingerprint(key: PublicKeyJwk): Promise<string> {
  return sha256(canonicalize(publicPart(key)));
}

export async function generateKeyPair(): Promise<{ publicKey: PublicKeyJwk; privateKey: PrivateKeyJwk }> {
  const pair = await crypto.subtle.generateKey(KEY_ALGORITHM, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  if (!jwk.x || !jwk.y || !jwk.d) throw new Error('generateKeyPair: the platform returned an incomplete key');
  const publicKey: PublicKeyJwk = { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y };
  return { publicKey, privateKey: { ...publicKey, d: jwk.d } };
}

export async function signText(privateKey: PrivateKeyJwk, text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'jwk',
    { ...publicPart(privateKey), d: privateKey.d },
    KEY_ALGORITHM,
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(SIGN_ALGORITHM, key, new TextEncoder().encode(text));
  return toBase64Url(new Uint8Array(signature));
}

/** Returns false for every kind of bad input, so a caller cannot mistake an error for success. */
export async function verifyText(publicKey: PublicKeyJwk, signature: string, text: string): Promise<boolean> {
  const bytes = fromBase64Url(signature);
  if (!bytes) return false;
  try {
    const key = await crypto.subtle.importKey('jwk', publicPart(publicKey), KEY_ALGORITHM, false, ['verify']);
    return await crypto.subtle.verify(SIGN_ALGORITHM, key, bytes, new TextEncoder().encode(text));
  } catch {
    return false;
  }
}
