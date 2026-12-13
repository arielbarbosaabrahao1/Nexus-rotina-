interface ChatMessageInput {
  role: 'user' | 'model';
  text: string;
}

interface RuntimeContextInput {
  userName?: string;
  activeDate?: string;
  completionPercentage?: number;
  completedCount?: number;
  totalScheduled?: number;
  streakDays?: number;
  hardDayModeActive?: boolean;
  routineSummary?: string;
  activeProject?: { name: string; instructions: string } | null;
  documentContext?: { fileName: string; kind: string; content: string } | null;
  attachmentNote?: string | null;
}

// Limite simples em memória por IP (evita rajadas automáticas na mesma instância)
const ipRateMap = new Map<string, { count: number; windowStart: number }>();
const RATE_WINDOW_MS = 60_000; // 1 minuto
const MAX_REQUESTS_PER_MINUTE = 15;

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = ipRateMap.get(ip);

  if (!entry || now - entry.windowStart > RATE_WINDOW_MS) {
    ipRateMap.set(ip, { count: 1, windowStart: now });
    return false;
  }

  if (entry.count >= MAX_REQUESTS_PER_MINUTE) {
    return true;
  }

  entry.count += 1;
  return false;
}

function buildSystemInstruction(ctx: RuntimeContextInput): string {
  const userName = ctx?.userName || 'usuário';
  const lines: string[] = [
    'Você é o NEXUS, um assistente inteligente de rotina, estudos, produtividade e bem-estar.',
    'Converse em português do Brasil de forma natural, humana, clara, acolhedora e objetiva.',
    'Responda diretamente ao que foi perguntado sem forçar escolhas de menu artificiais.',
    'Dados reais do usuário na data selecionada (use apenas estes dados ao falar do progresso dele):',
    `- Nome: ${userName}`,
    `- Data: ${ctx?.activeDate || 'hoje'}`,
    `- Progresso: ${ctx?.completionPercentage ?? 0}% (${ctx?.completedCount ?? 0} de ${ctx?.totalScheduled ?? 0} tarefas concluídas)`,
    `- Sequência (streak): ${ctx?.streakDays ?? 0} dia(s)`,
    `- Modo "Dia Difícil": ${ctx?.hardDayModeActive ? 'Ativo' : 'Inativo'}`,
    `- Atividades de hoje:\n${ctx?.routineSummary || 'Nenhuma atividade cadastrada.'}`
  ];

  if (ctx?.activeProject) {
    lines.push(
      `\n[PROJETO ATIVO: "${ctx.activeProject.name}"]`,
      `Diretriz do projeto: ${ctx.activeProject.instructions}`
    );
  }

  if (ctx?.documentContext && ctx.documentContext.content) {
    lines.push(
      `\n[DOCUMENTO ANEXADO: "${ctx.documentContext.fileName}" (${ctx.documentContext.kind})]`,
      `Conteúdo extraído:\n"""\n${ctx.documentContext.content.slice(0, 22000)}\n"""`
    );
  } else if (ctx?.attachmentNote) {
    lines.push(`\n[ANEXO]: ${ctx.attachmentNote}`);
  }

  return lines.join('\n');
}

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-nexus-invite');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido. Use POST.' });
  }

  // 1. Proteção Anti-Spam por IP
  const forwardedFor = req.headers['x-forwarded-for'];
  const clientIp = Array.isArray(forwardedFor)
    ? forwardedFor[0]
    : typeof forwardedFor === 'string'
      ? forwardedFor.split(',')[0].trim()
      : 'unknown';

  if (isRateLimited(clientIp)) {
    return res.status(429).json({
      error: 'Muitas mensagens em pouco tempo. Aguarde 1 minuto e tente novamente.',
    });
  }

  // 2. Proteção por Código de Convite Opcional (NEXUS_INVITE_CODE)
  const configuredInviteCode = (process.env.NEXUS_INVITE_CODE || '').trim();
  if (configuredInviteCode) {
    const providedCode = String(req.headers['x-nexus-invite'] || '').trim();
    if (providedCode !== configuredInviteCode) {
      return res.status(401).json({
        error: 'Acesso restrito por Código de Convite. Informe o código na engrenagem (Configurações → IA Gemini & Backend).',
      });
    }
  }

  // 3. Validação da chave da API do Google Gemini
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: 'Variável de ambiente GEMINI_API_KEY não configurada na Vercel.',
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const rawMessages: ChatMessageInput[] = Array.isArray(body.messages) ? body.messages : [];
    const context: RuntimeContextInput = body.context || {};
    const model = typeof body.model === 'string' && body.model.startsWith('gemini-')
      ? body.model
      : 'gemini-3.5-flash-lite';

    const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
    for (const m of rawMessages.slice(-16)) {
      const role = m.role === 'model' ? 'model' : 'user';
      const text = String(m.text || '').trim();
      if (!text) continue;
      if (contents.length > 0 && contents[contents.length - 1].role === role) {
        contents[contents.length - 1].parts[0].text += `\n\n${text}`;
      } else {
        contents.push({ role, parts: [{ text }] });
      }
    }

    while (contents.length > 0 && contents[0].role !== 'user') {
      contents.shift();
    }

    if (contents.length === 0) {
      return res.status(400).json({ error: 'Nenhuma mensagem válida enviada.' });
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: buildSystemInstruction(context) }],
        },
        contents,
        generationConfig: {
          temperature: 0.7,
          topP: 0.95,
          maxOutputTokens: 2048,
        },
      }),
    });

    const data = await upstream.json();
    if (!upstream.ok) {
      return res.status(upstream.status).json({
        error: data?.error?.message || `Erro na API Gemini (HTTP ${upstream.status})`,
      });
    }

    const reply =
      data?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p.text || '')
        .join('')
        .trim() || '';

    if (!reply) {
      return res.status(502).json({ error: 'Resposta vazia retornada pelo Gemini.' });
    }

    return res.status(200).json({ reply, model });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Erro interno no endpoint /api/chat.' });
  }
}