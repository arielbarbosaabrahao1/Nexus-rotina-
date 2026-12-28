import crypto from 'crypto';

const COOKIE_NAME = 'nexus_session';
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 7; // 7 dias

export interface SessionPayload {
  id: string;
  email: string;
  name: string;
  provider?: string; 
  csrfToken: string;
  exp: number;
}

function getSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('SESSION_SECRET ausente ou menor que 32 caracteres.');
  }
  return secret;
}

function signData(encoded: string): string {
  return crypto.createHmac('sha256', getSecret()).update(encoded).digest('base64url');
}

export function createSessionCookie(user: {
  id: string;
  email: string;
  name: string;
  provider?: string;
  csrfToken?: string;
}) { 

    const csrfToken = user.csrfToken || crypto.randomBytes(24).toString('hex');

  const payload: SessionPayload = {
    id: user.id,
    email: user.email,
    name: user.name,
    provider: user.provider || 'email',
    csrfToken,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000
  };

  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = signData(encoded);
  const token = `${encoded}.${signature}`;

  const cookieHeader = `${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SEC}`;
  return { cookieHeader, csrfToken };
}

export function clearSessionCookie(): string {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function readSessionFromRequest(req: any): SessionPayload | null {
  try {
    const rawCookie = String(req.headers?.cookie || '');
    const match = rawCookie
      .split(';')
      .map((c) => c.trim())
      .find((c) => c.startsWith(`${COOKIE_NAME}=`));

    if (!match) return null;
    const token = match.slice(COOKIE_NAME.length + 1);
    const [encoded, signature] = token.split('.');
    if (!encoded || !signature) return null;

    const expectedSig = signData(encoded);
    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

export function validateCsrf(req: any, session: SessionPayload): boolean {
  const headerToken = String(req.headers?.['x-csrf-token'] || '').trim();
  if (!headerToken || !session.csrfToken) return false;
  const a = Buffer.from(headerToken);
  const b = Buffer.from(session.csrfToken);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
