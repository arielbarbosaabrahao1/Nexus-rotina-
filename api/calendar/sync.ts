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

const ICS_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

function getNextValidDateStr(daysOfWeek: number[], timeZone: string): string {
  // Obtém a data atual exata no fuso horário do usuário (ex: America/Fortaleza)
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  const localTodayStr = formatter.format(new Date()); // YYYY-MM-DD
  const [y, m, d] = localTodayStr.split('-').map(Number);
  const baseDate = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));

  for (let i = 0; i < 7; i++) {
    const candidate = new Date(baseDate);
    candidate.setUTCDate(baseDate.getUTCDate() + i);
    if (daysOfWeek.includes(candidate.getUTCDay())) {
      const cy = candidate.getUTCFullYear();
      const cm = String(candidate.getUTCMonth() + 1).padStart(2, '0');
      const cd = String(candidate.getUTCDate()).padStart(2, '0');
      return `${cy}-${cm}-${cd}`;
    }
  }
  return localTodayStr;
}

function addMinutesToTime(timeStr: string, addMins: number): string {
  const [hh, mm] = String(timeStr || '08:00').split(':').map(Number);
  const total = (hh * 60 + mm + addMins) % (24 * 60);
  const nh = String(Math.floor(total / 60)).padStart(2, '0');
  const nm = String(total % 60).padStart(2, '0');
  return `${nh}:${nm}`;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido.' });
  }

  const cookies = parseCookies(req.headers.cookie);
  const accessToken = cookies.nexus_gcal_token;

  if (!accessToken) {
    return res.status(401).json({
      needsAuth: true,
      authUrl: '/api/calendar/connect',
      error: 'Conecte sua conta Google Agenda primeiro.'
    });
  }

  const routines = Array.isArray(req.body?.routines) ? req.body.routines.slice(0, 30) : [];
  const timeZone = String(req.body?.timeZone || 'America/Fortaleza');

  if (!routines.length) {
    return res.status(400).json({ error: 'Nenhum hábito cadastrado para sincronizar.' });
  }

  let createdCount = 0;

  for (const r of routines) {
    const title = String(r.title || '').trim().slice(0, 120);
    if (!title) continue;

    const days = Array.isArray(r.daysOfWeek) && r.daysOfWeek.length
      ? r.daysOfWeek.filter((d: unknown) => typeof d === 'number' && d >= 0 && d <= 6)
      : [1, 2, 3, 4, 5];

    const startDate = getNextValidDateStr(days, timeZone);
    const startTime = /^\d{2}:\d{2}$/.test(String(r.time)) ? String(r.time) : '08:00';
    const endTime = /^\d{2}:\d{2}$/.test(String(r.endTime)) ? String(r.endTime) : addMinutesToTime(startTime, 45);
    const byDay = days.map((d: number) => ICS_DAYS[d]).join(',');

    const eventBody = {
      summary: `[Nexus] ${title}`,
      description: `Hábito sincronizado automaticamente pelo Nexus (${r.category || 'Geral'}).`,
      start: {
        dateTime: `${startDate}T${startTime}:00`,
        timeZone
      },
            end: {
        dateTime: `${startDate}T${endTime}:00`,
        timeZone
      },
      recurrence: [`RRULE:FREQ=WEEKLY;BYDAY=${byDay}`],
      reminders: {
        useDefault: false,
        overrides: [
          { method: 'popup', minutes: 5 },
          { method: 'popup', minutes: 1 }
        ]
      }
    };

           const calendarEventsUrl = 'https://' + ['www', 'googleapis', 'com'].join('.') + '/calendar/v3/calendars/primary/events';
    const gRes = await fetch(calendarEventsUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(eventBody)
    });

    if (gRes.status === 401) {
      return res.status(401).json({
        needsAuth: true,
        authUrl: '/api/calendar/connect',
        error: 'Sessão do Google Agenda expirada. Reconecte.'
      });
    }

    if (gRes.ok) {
      createdCount++;
    }
  }

  return res.status(200).json({
    ok: true,
    createdCount
  });
}