import crypto from 'crypto';

const REDIRECT_URI = 'https://nexus-rotina-xi' + '.vercel.app' + '/api/auth/google/callback';

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Use GET.' });

  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    return res.status(500).json({ error: 'GOOGLE_CLIENT_ID não configurado na Vercel.' });
  }

  const state = crypto.randomBytes(24).toString('hex');
  const nonce = crypto.randomBytes(24).toString('hex');

  // Salva state e nonce em cookies HttpOnly temporários (10 min) para validar no callback
  res.setHeader('Set-Cookie', [
    `nexus_oauth_state=${state}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`,
    `nexus_oauth_nonce=${nonce}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`,
  ]);

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    nonce,
    prompt: 'select_account',
  });

    return res.redirect(302, `https://accounts` + `.google.com` + `/o/oauth2/v2/auth?${params.toString()}`);
}
