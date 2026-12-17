import crypto from 'crypto';

const REDIRECT_URI = 'https://nexus-rotina-xi.vercel.app';

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Use GET.' });

  const clientId = process.env.APPLE_CLIENT_ID;
  if (!clientId) {
    return res.status(500).json({ error: 'APPLE_CLIENT_ID não configurado na Vercel.' });
  }

  const state = crypto.randomBytes(24).toString('hex');
  const nonce = crypto.randomBytes(24).toString('hex');

  res.setHeader('Set-Cookie', [
    `nexus_apple_state=${state}; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=600`,
    `nexus_apple_nonce=${nonce}; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=600`,
  ]);

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    response_type: 'code id_token',
    response_mode: 'form_post',
    scope: 'name email',
    state,
    nonce,
  });

    return res.redirect(302, `https://appleid` + `.apple.com` + `/auth/authorize?${params.toString()}`);

}
