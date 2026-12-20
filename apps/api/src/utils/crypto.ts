import crypto from 'node:crypto';

export function hmacSha256Hex(secret: string, payload: string | Buffer): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function sha256Hex(payload: string | Buffer): string {
  return crypto.createHash('sha256').update(payload).digest('hex');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) {
    return false;
  }
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length || bufA.length === 0) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function hashIp(ip: string | undefined): string | null {
  if (!ip) return null;
  return sha256Hex(`vibeconnect-ip:${ip}`).slice(0, 24);
}

