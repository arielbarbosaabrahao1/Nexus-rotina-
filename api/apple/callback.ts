import crypto from 'crypto';
import { sql, logAppEvent } from '../../../src/lib/db';
import { createSessionCookie } from '../../../src/lib/session';

const APP_URL = 'https://nexus-rotina-xi' + '.vercel.app';
const REDIRECT_URI = `${APP_URL}/api/auth/apple/callback`;

function readCookie(req: any, name: string): string {
  const raw = String(req.headers?.cookie || '');
  const found = raw.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${name}=`));
  return found ? found.slice(name.length + 1) : '';
}

function generateAppleClientSecret(): string {
  const teamId = process.env.APPLE_TEAM_ID!;
  const clientId = process.env.APPLE_CLIENT_ID!;
  const keyId = process.env.APPLE_KEY_ID!;
  const privateKeyPem = String(process.env.APPLE_PRIVATE_KEY || '').replace(/\\n/g, '\n');

  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'ES256', kid: keyId })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      iss: teamId,
      iat: now,
      exp: now + 300,
      aud: 'https://appleid' + '.apple.com',
      sub: clientId,
    })
  ).toString('base64url');

  const sign = crypto.createSign('SHA256');
  sign.update(`${header}.${payload}`);
  const signature = sign.sign({ key: privateKeyPem, dsaEncoding: 'ieee-p1363' }).toString('base64url');

  return `${header}.${payload}.${signature}`;
}

async function verifyAppleIdToken(idToken: string, expectedAud: string, expectedNonce: string) {
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('id_token Apple inválido.');

  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));

  if (payload.iss !== 'https://appleid' + '.apple.com') throw new Error('Issuer Apple inválido.');
  if (payload.aud !== expectedAud) throw new Error('Audience Apple inválida.');
  if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) throw new Error('Token Apple expirado.');
  if (expectedNonce && payload.nonce !== expectedNonce) throw new Error('Nonce Apple inválido.');

  const jwksResp = await fetch('https://appleid' + '.apple.com' + '/auth/keys');
  const { keys } = await jwksResp.json();
  const jwk = (keys || []).find((k: any) => k.kid === header.kid);
  if (!jwk) throw new Error('Chave pública da Apple não encontrada.');

  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  if (!verifier.verify(publicKey, Buffer.from(parts[2], 'base64url'))) {
    throw new Error('Assinatura JWT da Apple inválida.');
  }

  return payload;
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });

  const body = typeof req.body === 'string' ? Object.fromEntries(new URLSearchParams(req.body)) : req.body || {};
  const code = String(body.code || '');
  const returnedState = String(body.state || '');
  const savedState = readCookie(req, 'nexus_apple_state');
  const savedNonce = readCookie(req, 'nexus_apple_nonce');

  if (!code || !returnedState || !savedState || returnedState !== savedState) {
    return res.redirect(302, `${APP_URL}/?auth_error=apple_csrf_invalid`);
  }

  const clientId = process.env.APPLE_CLIENT_ID!;

  try {
    const clientSecret = generateAppleClientSecret();
    const tokenResp = await fetch('https://appleid' + '.apple.com' + '/auth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        grant_type: 'authorization_code',
        redirect_uri: REDIRECT_URI,
      }),
    });

    const tokens = await tokenResp.json();
    if (!tokenResp.ok || !tokens.id_token) {
      throw new Error(tokens.error || 'Falha ao validar código na Apple.');
    }

    const claims = await verifyAppleIdToken(tokens.id_token, clientId, savedNonce);
    const appleSub = String(claims.sub);
    const email = String(claims.email || `${appleSub}@appleid.com`).toLowerCase();

    let userName = 'Usuário Apple';
    if (body.user) {
      try {
        const parsedUser = typeof body.user === 'string' ? JSON.parse(body.user) : body.user;
        const fullName = [parsedUser?.name?.firstName, parsedUser?.name?.lastName].filter(Boolean).join(' ').trim();
        if (fullName) userName = fullName.slice(0, 80);
      } catch {}
    }

    let found = await sql`SELECT id, name, email FROM users WHERE apple_sub = ${appleSub} LIMIT 1`;
    let user = found[0];

    if (!user) {
      const emailConflict = await sql`SELECT id FROM users WHERE email = ${email} LIMIT 1`;
      if (emailConflict.length > 0) {
        return res.redirect(302, `${APP_URL}/?auth_error=email_already_registered_locally`);
      }

      const inserted = await sql`
        INSERT INTO users (name, email, apple_sub)
        VALUES (${userName}, ${email}, ${appleSub})
        RETURNING id, name, email
      `;
      user = inserted[0];
    }

    const { cookieHeader } = createSessionCookie(user);
    res.setHeader('Set-Cookie', [
      cookieHeader,
      'nexus_apple_state=; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=0',
      'nexus_apple_nonce=; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=0',
    ]);

    await logAppEvent({
      level: 'audit',
      source: 'oauth-apple',
      eventName: 'APPLE_LOGIN_SUCCESS',
      message: `Login Apple concluído (${appleSub})`,
      userId: user.id,
    });

    return res.redirect(302, `${APP_URL}/?oauth=apple_ok`);
  } catch (err: any) {
    await logAppEvent({
      level: 'error',
      source: 'oauth-apple',
      eventName: 'APPLE_LOGIN_ERROR',
      message: String(err?.message || 'Erro no callback Sign in with Apple.'),
    });
    return res.redirect(302, `${APP_URL}/?auth_error=apple_failed`);
  }
}
