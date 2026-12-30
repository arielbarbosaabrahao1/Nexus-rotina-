import type { VercelRequest, VercelResponse } from '@vercel/node';
import crypto from 'crypto';

export default function handler(req: VercelRequest, res: VercelResponse) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const appUrl = (process.env.APP_URL || 'https://nexus-rotina-xi.vercel.app').replace(/\/$/, '');

  if (!clientId) {
    return res.status(500).json({ error: 'GOOGLE_CLIENT_ID não configurado na Vercel.' });
  }

  const state = crypto.randomBytes(24).toString('hex');
  const redirectUri = `${appUrl}/api/calendar/callback`;

  res.setHeader(
    'Set-Cookie',
    `nexus_gcal_state=${state}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`
  );

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/calendar.events',
    access_type: 'offline',
    prompt: 'consent',
    state
  });

      const authBaseUrl = 'https://' + ['accounts', 'google', 'com'].join('.') + '/o/oauth2/v2/auth';
  return res.redirect(302, `${authBaseUrl}?${params.toString()}`);

}