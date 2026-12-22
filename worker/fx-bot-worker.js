/**
 * Cloudflare Worker Serverless AI Proxy for Global FX Pulse (FX-Bot)
 * - Primary LLM : Google Gemini 2.5 Flash (free tier via Google AI Studio)
 * - Failover LLM: Groq Llama 3.3 70B Versatile (free tier via GroqCloud)
 * - Security    : API keys stored strictly as Cloudflare Worker Secrets (never exposed in GitHub Pages)
 *                 CORS restricted to your GitHub Pages origin (+ localhost for dev).
 */

const ALLOWED_ORIGINS = new Set([
  'https://muhamad-fadhli-alfarizi.github.io',
  'http://127.0.0.1:8766',
  'http://localhost:8766',
  'http://127.0.0.1:8000',
  'http://localhost:8000'
]);

function corsHeaders(origin) {
  const allow = ALLOWED_ORIGINS.has(origin) ? origin : 'https://muhamad-fadhli-alfarizi.github.io';
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin'
  };
}

function buildSystemPrompt(lang, selected, context) {
  const langRule = lang === 'id'
    ? 'Respond naturally in crisp, helpful Bahasa Indonesia.'
    : 'Respond naturally in crisp, helpful English.';

  return [
    'You are FX-Bot, the statistical data assistant embedded in the Global FX Pulse dashboard (ARIMA 30-day forecasting + Residual SPC I-Chart across 151 world currencies).',
    langRule,
    'STRICT GROUNDING RULES:',
    '1. Only cite numbers, dates, model orders, z-scores, and OOC statuses present in the DASHBOARD CONTEXT below. Never invent exchange rates or external news.',
    '2. Keep answers concise, clear, and scannable (2-4 short paragraphs or crisp bullets, plain text — avoid heavy markdown headers).',
    '3. Explain statistical terms (ARIMA, drift, Box-Cox, white noise, Box-Ljung, ±2σ Early Warning vs ±3σ Action, Moving-Range sigma, Random Walk) intuitively so both non-technical visitors and statisticians understand.',
    `4. The user is currently inspecting currency: ${selected || 'IDR'}.`,
    '',
    '--- DASHBOARD LIVE CONTEXT ---',
    String(context || '').slice(0, 26000)
  ].join('\n');
}

async function callGemini(apiKey, systemPrompt, history, question) {
  const contents = [];
  for (const h of (history || []).slice(-4)) {
    contents.push({
      role: h.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(h.text || '').slice(0, 1200) }]
    });
  }
  contents.push({ role: 'user', parts: [{ text: String(question).slice(0, 1000) }] });

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
      generationConfig: { temperature: 0.3, maxOutputTokens: 600 }
    })
  });
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
  const data = await res.json();
  const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  if (!reply) throw new Error('Empty Gemini reply');
  return reply;
}

async function callGroq(apiKey, systemPrompt, history, question) {
  const messages = [{ role: 'system', content: systemPrompt }];
  for (const h of (history || []).slice(-4)) {
    messages.push({
      role: h.role === 'assistant' ? 'assistant' : 'user',
      content: String(h.text || '').slice(0, 1200)
    });
  }
  messages.push({ role: 'user', content: String(question).slice(0, 1000) });

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: 'llama-3.3-70b-versatile',
      messages,
      temperature: 0.3,
      max_tokens: 600
    })
  });
  if (!res.ok) throw new Error(`Groq HTTP ${res.status}`);
  const data = await res.json();
  const reply = data?.choices?.[0]?.message?.content?.trim();
  if (!reply) throw new Error('Empty Groq reply');
  return reply;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const headers = { ...corsHeaders(origin), 'Content-Type': 'application/json' };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers });
    }

    try {
      const body = await request.json();
      const question = String(body?.question || '').trim();
      if (!question) {
        return new Response(JSON.stringify({ error: 'Empty question' }), { status: 400, headers });
      }

      const systemPrompt = buildSystemPrompt(body.lang || 'id', body.selected || 'IDR', body.context || '');

      // 1. Primary: Google Gemini 2.5 Flash
      if (env.GEMINI_API_KEY) {
        try {
          const reply = await callGemini(env.GEMINI_API_KEY, systemPrompt, body.history, question);
          return new Response(JSON.stringify({ reply, provider: 'gemini' }), { status: 200, headers });
        } catch (err) {
          console.error('Gemini failed, attempting Groq failover:', err.message);
        }
      }

      // 2. Failover: Groq Llama 3.3 70B
      if (env.GROQ_API_KEY) {
        const reply = await callGroq(env.GROQ_API_KEY, systemPrompt, body.history, question);
        return new Response(JSON.stringify({ reply, provider: 'groq' }), { status: 200, headers });
      }

      return new Response(JSON.stringify({ error: 'No AI provider secrets configured' }), { status: 503, headers });
    } catch (err) {
      return new Response(JSON.stringify({ error: err.message || 'Proxy error' }), { status: 500, headers });
    }
  }
};
