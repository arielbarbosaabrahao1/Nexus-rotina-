import { readSessionFromRequest } from '../../src/lib/session';

const ALLOWED_ORIGIN = 'https://nexus-rotina-xi.vercel.app';

export default async function handler(req: any, res: any) {
  const origin = req.headers.origin;
  if (origin === ALLOWED_ORIGIN) {
    res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Use GET.' });

  const session = readSessionFromRequest(req);
  if (!session) {
    return res.status(200).json({ authenticated: false, user: null });
  }

  return res.status(200).json({
  authenticated: true,
  csrfToken: session.csrfToken,
  user: {
    id: session.id,
    name: session.name,
    email: session.email,
    provider: session.provider || 'email' // <-- adicione esta linha
  }
});
}