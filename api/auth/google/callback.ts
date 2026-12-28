import crypto from 'crypto';
import { sql, logAppEvent } from '../../../src/lib/db';
import { createSessionCookie } from '../../../src/lib/session';

const APP_URL = 'https://nexus-rotina-xi.vercel.app';
const REDIRECT_URI = `${APP_URL}/api/auth/google/callback`;

function readCookie(req: any, name: string): string {
  const raw = String(req.headers?.cookie || '');
  const found = raw.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${name}=`));
  return found ? found.slice(name.length + 1) : '';
}

async function verifyGoogleIdToken(idToken: string, expectedAud: string, expectedNonce: string) {
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('Token JWT inválido.');

  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));

  // 1. Valida issuer, audience, expiração e nonce
  if (payload.iss !== 'https://accounts.google.com' && payload.iss !== 'accounts.google.com') {
    throw new Error('Issuer (iss) do Google inválido.');
  }
  if (payload.aud !== expectedAud) {
    throw new Error('Audience (aud) inválida.');
  }
  if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
    throw new Error('Token expirado (exp).');
  }
  if (!expectedNonce || payload.nonce !== expectedNonce) {
    throw new Error('Nonce inválido (possível replay attack).');
  }

  // 2. Valida assinatura RS256 contra as chaves públicas oficiais do Google
  const jwksResp = await fetch('https://www' + '.googleapis.com' + '/oauth2/v3/certs');
  const { keys } = await jwksResp.json();
  const jwk = (keys || []).find((k: any) => k.kid === header.kid);
  if (!jwk) throw new Error('Chave pública do Google (kid) não encontrada.');

  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  const isValidSig = verifier.verify(publicKey, Buffer.from(parts[2], 'base64url'));

  if (!isValidSig) throw new Error('Assinatura JWT do Google inválida.');
  return payload;
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Use GET.' });

  const code = String(req.query?.code || '');
  const returnedState = String(req.query?.state || '');
  const savedState = readCookie(req, 'nexus_oauth_state');
  const savedNonce = readCookie(req, 'nexus_oauth_nonce');

  if (!code || !returnedState || !savedState || returnedState !== savedState) {
    return res.redirect(302, `${APP_URL}/?auth_error=csrf_state_invalid`);
  }

  const clientId = process.env.GOOGLE_CLIENT_ID!;
 const clientSecret = process.env.GOOGLE_CLIENT_SECRET!;

  try {
    const tokenResp = await fetch('https://oauth2' + '.googleapis.com' + '/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: REDIRECT_URI,
        grant_type: 'authorization_code',
      }),
    });

    const tokens = await tokenResp.json();
    if (!tokenResp.ok || !tokens.id_token) {
      throw new Error(tokens.error_description || 'Falha ao trocar code por token no Google.');
    }

    const claims = await verifyGoogleIdToken(tokens.id_token, clientId, savedNonce);
    const googleSub = String(claims.sub);
    const email = String(claims.email || '').toLowerCase();
    const name = String(claims.name || email.split('@')[0] || 'Usuário Google').slice(0, 80);

    // Vincula exclusivamente pelo google_sub (não auto-associa contas locais apenas por e-mail)
    let found = await sql`SELECT id, name, email FROM users WHERE google_sub = ${googleSub} LIMIT 1`;
    let user = found[0];

    if (!user) {
      // Verifica se já existe conta local com mesmo e-mail para evitar colisão silenciosa
      const emailConflict = await sql`SELECT id FROM users WHERE email = ${email} LIMIT 1`;
      if (emailConflict.length > 0) {
        return res.redirect(302, `${APP_URL}/?auth_error=email_already_registered_locally`);
      }

      const inserted = await sql`
        INSERT INTO users (name, email, google_sub)
        VALUES (${name}, ${email}, ${googleSub})
        RETURNING id, name, email
      `;
      user = inserted[0];
    }

        const { cookieHeader } = createSessionCookie({
      id: user.id,
      email: user.email,
      name: user.name,
      provider: 'google'
    });
    res.setHeader('Set-Cookie', [
      cookieHeader,
      'nexus_oauth_state=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0',
      'nexus_oauth_nonce=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0',
    ]);

    await logAppEvent({
      level: 'audit',
      source: 'oauth-google',
      eventName: 'GOOGLE_LOGIN_SUCCESS',
      message: `Login Google concluído (${email})`,
      userId: user.id,
    });

    return res.redirect(302, `${APP_URL}/?oauth=google_ok`);
  } catch (err: any) {
    await logAppEvent({
      level: 'error',
      source: 'oauth-google',
      eventName: 'GOOGLE_LOGIN_ERROR',
      message: String(err?.message || 'Erro no callback Google OAuth.'),
    });
    return res.redirect(302, `${APP_URL}/?auth_error=google_failed`);
  }
}
