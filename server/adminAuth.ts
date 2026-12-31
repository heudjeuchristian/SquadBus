import crypto from 'node:crypto';

const PLACEHOLDER_PASSCODE = 'MY_ADMIN_PASSCODE';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

// In-memory signing secret fallback when ADMIN_SESSION_SECRET is not set in env
const SIGNING_SECRET = process.env.ADMIN_SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

export type AdminAuthSource = 'env' | 'claimed' | 'none';

export function getEnvAdminPasscode(): string | null {
  const val = process.env.ADMIN_PASSCODE?.trim();
  if (!val || val === PLACEHOLDER_PASSCODE) return null;
  return val;
}

export function getAdminAuthSource(claimedPasswordHash?: string | null): AdminAuthSource {
  if (getEnvAdminPasscode()) return 'env';
  if (claimedPasswordHash) return 'claimed';
  return 'none';
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasswordHash(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const expectedBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, expectedBuf.length);
  if (derivedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, expectedBuf);
}

export function verifyAdminPasscode(input: string, claimedPasswordHash?: string | null): boolean {
  const envPasscode = getEnvAdminPasscode();
  if (envPasscode) {
    const a = Buffer.from(input, 'utf-8');
    const b = Buffer.from(envPasscode, 'utf-8');
    // Hash both inputs first so timingSafeEqual always receives equal-length buffers
    const digestA = crypto.createHash('sha256').update(a).digest();
    const digestB = crypto.createHash('sha256').update(b).digest();
    return crypto.timingSafeEqual(digestA, digestB);
  }
  if (claimedPasswordHash) {
    return verifyPasswordHash(input, claimedPasswordHash);
  }
  return false;
}

interface TokenPayload {
  role: 'admin';
  iat: number;
  exp: number;
  jti: string;
}

function base64UrlEncode(input: string): string {
  return Buffer.from(input, 'utf-8').toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf-8');
}

function signPayload(encodedPayload: string): string {
  return crypto.createHmac('sha256', SIGNING_SECRET).update(encodedPayload).digest('base64url');
}

export function issueAdminToken(): { token: string; expiresAt: string } {
  const now = Date.now();
  const payload: TokenPayload = {
    role: 'admin',
    iat: now,
    exp: now + SESSION_TTL_MS,
    jti: crypto.randomUUID(),
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = signPayload(encoded);
  return {
    token: `${encoded}.${sig}`,
    expiresAt: new Date(payload.exp).toISOString(),
  };
}

export function verifyAdminToken(token: string | undefined | null): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return false;
  const expectedSig = signPayload(encoded);
  const sigBuf = Buffer.from(sig, 'utf-8');
  const expectedBuf = Buffer.from(expectedSig, 'utf-8');
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;

  try {
    const payload = JSON.parse(base64UrlDecode(encoded)) as TokenPayload;
    if (payload.role !== 'admin') return false;
    if (typeof payload.exp !== 'number' || Date.now() >= payload.exp) return false;
    return true;
  } catch {
    return false;
  }
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}
