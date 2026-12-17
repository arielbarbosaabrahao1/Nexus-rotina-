import { sql, logAppEvent } from '../src/lib/db';

const ALLOWED_ORIGIN = 'https://nexus-rotina-xi.vercel.app';
const feedbackRateMap = new Map<string, number>();

export default async function handler(req: any, res: any) {
  const origin = req.headers.origin;
  if (origin === ALLOWED_ORIGIN) {
    res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  if (origin && origin !== ALLOWED_ORIGIN) {
    return res.status(403).json({ error: 'Origem não autorizada.' });
  }

  const clientIp = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || 'unknown').split(',')[0].trim();
  const lastSubmit = feedbackRateMap.get(clientIp) || 0;
  if (Date.now() - lastSubmit < 30_000) {
    return res.status(429).json({ error: 'Aguarde 30 segundos antes de enviar outro feedback.' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const rating = Number(body.rating);
    const category = String(body.category || 'geral').trim().slice(0, 40);
    const message = String(body.message || '').trim();
    const userId = body.userId ? String(body.userId).trim() : null;

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ error: 'Nota deve ser entre 1 e 5.' });
    }
    if (message.length < 5 || message.length > 2000) {
      return res.status(400).json({ error: 'O comentário deve ter entre 5 e 2000 caracteres.' });
    }

    feedbackRateMap.set(clientIp, Date.now());

    await sql`
      INSERT INTO feedbacks (user_id, rating, category, message)
      VALUES (${userId}, ${rating}, ${category}, ${message})
    `;

    await logAppEvent({
      level: 'info',
      source: 'feedback',
      eventName: 'FEEDBACK_RECEIVED',
      message: `Feedback nota ${rating} (${category})`,
      userId,
    });

    return res.status(201).json({ ok: true });
  } catch (err: any) {
    await logAppEvent({
      level: 'error',
      source: 'feedback',
      eventName: 'FEEDBACK_ERROR',
      message: String(err?.message || 'Erro ao salvar feedback.'),
    });
    return res.status(500).json({ error: 'Erro interno ao registrar feedback.' });
  }
}
