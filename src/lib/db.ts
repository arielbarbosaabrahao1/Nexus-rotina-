import { neon } from '@neondatabase/serverless';

// Conecta ao Vercel Postgres usando a variável de ambiente injetada
export const sql = neon(process.env.POSTGRES_URL!);

export interface AppLogInput {
  level: 'info' | 'warn' | 'error' | 'audit';
  source: string;
  eventName: string;
  message: string;
  userId?: string | null;
  durationMs?: number;
  metadata?: Record<string, unknown>;
}

export async function logAppEvent(entry: AppLogInput) {
  try {
    await sql`
      INSERT INTO app_logs (level, source, event_name, message, user_id, duration_ms, metadata)
      VALUES (
        ${entry.level},
        ${entry.source},
        ${entry.eventName},
        ${entry.message},
        ${entry.userId ?? null},
        ${entry.durationMs ?? null},
        ${JSON.stringify(entry.metadata ?? {})}::jsonb
      )
    `;
  } catch (err) {
    console.error('[Nexus DB Logger Fallback]', entry, err);
  }
}