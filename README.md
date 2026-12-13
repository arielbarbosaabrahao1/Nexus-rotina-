# Nexus — Assistente Inteligente de Rotina, Acessibilidade e Produtividade

Aplicação web de organização de rotina diária, registro de hábitos, rotina visual inclusiva (TEA/TDAH), leitura de documentos (`PDF`/`DOCX`) e acompanhamento de produtividade com **integração real ao Google Gemini** via endpoint protegido no servidor (`/api/chat`).

## Estrutura de Arquivos para Deploy na Vercel

```text
nexus-rotina/
├── index.html
├── README.md
└── api/
    └── chat.ts
```

## Variáveis de Ambiente

Configure na Vercel (**Project Settings → Environment Variables**):

* `GEMINI_API_KEY`: sua chave obtida no Google AI Studio (`aistudio.google.com/apikey`). Nunca coloque essa chave no `index.html` nem em arquivos enviados ao GitHub.

## Como Executar e Publicar

1. Suba os arquivos `index.html`, `README.md` e `api/chat.ts` para um repositório no GitHub.
2. Importe o repositório na **Vercel** (plano Hobby).
3. Cadastre a variável `GEMINI_API_KEY` antes ou logo após o deploy.
4. Acesse a URL gerada pela Vercel e teste o chat conectando-se automaticamente em `/api/chat`.

## Limitações Conhecidas

* A persistência de contas, rotinas, projetos e conversas no modo atual ocorre no `localStorage` do navegador do usuário (local-first), com exportação e importação manual de backup em `.json`.
* O reconhecimento de voz e a síntese de voz dependem do suporte nativo do navegador (`SpeechRecognition` e `speechSynthesis`).