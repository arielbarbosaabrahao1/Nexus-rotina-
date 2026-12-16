import { sql, logAppEvent } from '../src/lib/db';

const ALLOWED_ORIGIN = 'https://nexus-rotina-xi.vercel.app';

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

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const action = String(body.action || '').trim();
    const userId = String(body.userId || '').trim();

    if (!userId) {
      return res.status(400).json({ error: 'userId é obrigatório.' });
    }

    // 1. CARREGAR TODOS OS DADOS DO USUÁRIO AO ENTRAR
    if (action === 'load_all') {
      const [routines, dailyLogs, projects, conversations, messages] = await Promise.all([
        sql`SELECT * FROM routines WHERE user_id = ${userId} ORDER BY scheduled_time ASC`,
        sql`SELECT * FROM daily_logs WHERE user_id = ${userId} ORDER BY log_date DESC LIMIT 60`,
        sql`SELECT * FROM projects WHERE user_id = ${userId} ORDER BY created_at DESC`,
        sql`SELECT * FROM conversations WHERE user_id = ${userId} ORDER BY created_at DESC LIMIT 30`,
        sql`SELECT * FROM messages WHERE user_id = ${userId} ORDER BY created_at ASC LIMIT 500`,
      ]);

      return res.status(200).json({
        routines,
        dailyLogs,
        projects,
        conversations,
        messages,
      });
    }

    // 2. SALVAR / ATUALIZAR ROTINAS
    if (action === 'save_routine') {
      const { id, title, scheduledTime, active } = body.routine || {};
      if (id) {
        const updated = await sql`
          UPDATE routines
          SET title = ${String(title || '').slice(0, 200)},
              scheduled_time = ${String(scheduledTime || '08:00').slice(0, 10)},
              active = ${Boolean(active)}
          WHERE id = ${id} AND user_id = ${userId}
          RETURNING *
        `;
        return res.status(200).json({ routine: updated[0] });
      } else {
        const created = await sql`
          INSERT INTO routines (user_id, title, scheduled_time, active)
          VALUES (${userId}, ${String(title || '').slice(0, 200)}, ${String(scheduledTime || '08:00').slice(0, 10)}, ${active !== false})
          RETURNING *
        `;
        return res.status(201).json({ routine: created[0] });
      }
    }

    // 3. SALVAR PROGRESSO DIÁRIO
    if (action === 'save_daily_log') {
      const { logDate, completedRoutineIds, totalRoutines, percentage } = body.dailyLog || {};
      const saved = await sql`
        INSERT INTO daily_logs (user_id, log_date, completed_routine_ids, total_routines, percentage, updated_at)
        VALUES (${userId}, ${logDate}, ${completedRoutineIds || []}, ${Number(totalRoutines) || 0}, ${Number(percentage) || 0}, NOW())
        ON CONFLICT (user_id, log_date)
        DO UPDATE SET
          completed_routine_ids = EXCLUDED.completed_routine_ids,
          total_routines = EXCLUDED.total_routines,
          percentage = EXCLUDED.percentage,
          updated_at = NOW()
        RETURNING *
      `;
      return res.status(200).json({ dailyLog: saved[0] });
    }

    // 4. SALVAR NOVA MENSAGEM DO CHAT
    if (action === 'save_message') {
      const { conversationId, conversationTitle, projectId, role, content } = body.message || {};
      let convId = conversationId;

      if (!convId) {
        const newConv = await sql`
          INSERT INTO conversations (user_id, project_id, title)
          VALUES (${userId}, ${projectId || null}, ${String(conversationTitle || 'Nova conversa').slice(0, 120)})
          RETURNING id
        `;
        convId = newConv[0].id;
      }

      const savedMsg = await sql`
        INSERT INTO messages (conversation_id, user_id, role, content)
        VALUES (${convId}, ${userId}, ${role === 'assistant' ? 'assistant' : 'user'}, ${String(content || '').slice(0, 15000)})
        RETURNING *
      `;

      return res.status(201).json({ conversationId: convId, message: savedMsg[0] });
    }

    return res.status(400).json({ error: 'Ação de sincronização inválida.' });
  } catch (err: any) {
    await logAppEvent({
      level: 'error',
      source: 'sync',
      eventName: 'SYNC_ERROR',
      message: String(err?.message || 'Erro ao sincronizar dados.'),
    });
    return res.status(500).json({ error: 'Erro interno na sincronização.' });
  }
}
