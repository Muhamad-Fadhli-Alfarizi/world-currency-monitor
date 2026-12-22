# Deploying FX-Bot Serverless AI Proxy (Cloudflare Workers — Free Tier)

This Cloudflare Worker keeps your **Gemini** (primary) and **Groq** (failover) API keys strictly server-side so visitors on GitHub Pages get full conversational AI answers grounded in all 151 live currencies without exposing any secrets.

## 3-Minute Free Setup

1. **Get free API keys:**
   - **Gemini API Key** (primary): https://aistudio.google.com/apikey
   - **Groq API Key** (optional failover): https://console.groq.com/keys
2. **Deploy the Worker** (requires Node.js + free Cloudflare account — 100,000 free requests/day):
   ```bash
   cd worker
   npx wrangler login
   npx wrangler secret put GEMINI_API_KEY
   npx wrangler secret put GROQ_API_KEY    # optional failover
   npx wrangler deploy
   ```
3. **Connect the Worker URL to your Dashboard:**
   - Copy the deployed URL printed by Wrangler (e.g., `https://fx-pulse-bot.<your-subdomain>.workers.dev`).
   - Open `docs/fx-bot.js` line 12 and paste it into:
     ```js
     const WORKER_URL = 'https://fx-pulse-bot.<your-subdomain>.workers.dev';
     ```
   - Commit & push `docs/fx-bot.js` to `main`.

> **Resilient Fallback:** Even before deploying this Worker (or if free quotas are temporarily exhausted), FX-Bot automatically runs its built-in client-side engine so visitors can still query any of the 151 currencies, compare pairs, inspect today's OOC anomalies, and ask methodology questions with zero downtime.
