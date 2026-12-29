import type { VercelRequest, VercelResponse } from '@vercel/node';

function parseCookies(cookieHeader?: string): Record<string, string> {
  const list: Record<string, string> = {};
  if (!cookieHeader) return list;
  cookieHeader.split(';').forEach((part) => {
    const [k, ...v] = part.trim().split('=');
    if (k) list[k] = decodeURIComponent(v.join('='));
  });
  return list;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const code = String(req.query.code || '');
  const state = String(req.query.state || '');
  const cookies = parseCookies(req.headers.cookie);

  if (!code || !state || state !== cookies.nexus_gcal_state) {
    return res.redirect(302, '/?gcal=error_state');
  }

  const clientId = process.env.GOOGLE_CLIENT_ID || '';
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET || '';
  const appUrl = (process.env.APP_URL || 'https://nexus-rotina-xi.vercel.app').replace(/\/$/, '');
  const redirectUri = `${appUrl}/api/calendar/callback`;

  try {
           const tokenEndpoint = 'https://' + ['oauth2', 'googleapis', 'com'].join('.') + '/token';
    const tokenRes = await fetch(tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code'
      })
    });

    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      return res.redirect(302, '/?gcal=error_token');
    }

    const maxAge = Math.max(300, Number(tokenData.expires_in || 3500));
    res.setHeader('Set-Cookie', [
      `nexus_gcal_state=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
      `nexus_gcal_token=${encodeURIComponent(tokenData.access_token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`
    ]);

    return res.redirect(302, '/?gcal=connected');
  } catch {
    return res.redirect(302, '/?gcal=error_network');
  }
}