import crypto from 'crypto';
import { sql, logAppEvent } from '../src/lib/db';
import { createSessionCookie } from '../src/lib/session';

const ALLOWED_ORIGIN = 'https://nexus-rotina-xi.vercel.app';

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha512').toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, originalHash] = stored.split(':');
  if (!salt || !originalHash) return false;
  const hash = crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha512').toString('hex');
  return crypto.timingSafeEqual(Buffer.from(originalHash, 'hex'), Buffer.from(hash, 'hex'));
}

export default async function handler(req: any, res: any) {
  const origin = req.headers.origin;
  if (origin === ALLOWED_ORIGIN) {
    res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  if (origin && origin !== ALLOWED_ORIGIN) {
    return res.status(403).json({ error: 'Origem não autorizada.' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const action = String(body.action || '').trim();
    const email = String(body.email || '').trim().toLowerCase().slice(0, 150);
    const password = String(body.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'E-mail e senha são obrigatórios.' });
    }

    if (action === 'register') {
      const name = String(body.name || '').trim().slice(0, 80);
      if (!name) return res.status(400).json({ error: 'Informe como o Nexus deve te chamar.' });
      if (password.length < 8) return res.status(400).json({ error: 'A senha deve ter no mínimo 8 caracteres.' });

      const existing = await sql`SELECT id FROM users WHERE email = ${email} LIMIT 1`;
      if (existing.length > 0) {
        return res.status(409).json({ error: 'Já existe uma conta cadastrada com este e-mail.' });
      }

      const passwordHash = hashPassword(password);
      const inserted = await sql`
        INSERT INTO users (name, email, password_hash)
        VALUES (${name}, ${email}, ${passwordHash})
        RETURNING id, name, email, role, created_at
      `;

      const user = inserted[0];
      const { cookieHeader, csrfToken } = createSessionCookie({ id: user.id, email: user.email, name: user.name })
      res.setHeader('Set-Cookie', cookieHeader);

      await logAppEvent({
        level: 'audit',
        source: 'auth',
        eventName: 'USER_REGISTER',
        message: `Nova conta criada: ${email}`,
        userId: user.id,
      });

      return res.status(201).json({ user, csrfToken });
    }

    if (action === 'login') {
      const found = await sql`
        SELECT id, name, email, password_hash, role, created_at
        FROM users
        WHERE email = ${email}
        LIMIT 1
      `;

      if (found.length === 0 || !verifyPassword(password, found[0].password_hash)) {
        await logAppEvent({
          level: 'warn',
          source: 'auth',
          eventName: 'LOGIN_FAILED',
          message: `Tentativa de login inválida para: ${email}`,
        });
        return res.status(401).json({ error: 'E-mail ou senha incorretos.' });
      }

      const { password_hash, ...safeUser } = found[0];
      const { cookieHeader, csrfToken } = createSessionCookie({ id: safeUser.id, email: safeUser.email, name: safeUser.name })

      res.setHeader('Set-Cookie', cookieHeader);

      await logAppEvent({
        level: 'audit',
        source: 'auth',
        eventName: 'USER_LOGIN',
        message: `Login realizado: ${email}`,
        userId: safeUser.id,
      });

      return res.status(200).json({ user: safeUser, csrfToken });
    }

    if (action === 'delete') {
      const found = await sql`SELECT id, password_hash FROM users WHERE email = ${email} LIMIT 1`;
      if (found.length === 0 || !verifyPassword(password, found[0].password_hash)) {
        return res.status(401).json({ error: 'Senha incorreta para confirmar a exclusão.' });
      }

      await sql`DELETE FROM users WHERE id = ${found[0].id}`;
      await logAppEvent({
        level: 'audit',
        source: 'auth',
        eventName: 'USER_DELETED',
        message: `Conta excluída pelo titular (LGPD): ${email}`,
      });

      return res.status(200).json({ deleted: true });
    }

    return res.status(400).json({ error: 'Ação inválida.' });
  } catch (err: any) {
    await logAppEvent({
      level: 'error',
      source: 'auth',
      eventName: 'AUTH_ERROR',
      message: String(err?.message || 'Erro interno na autenticação.'),
    });
    return res.status(500).json({ error: 'Erro interno no servidor de autenticação.' });
  }
}