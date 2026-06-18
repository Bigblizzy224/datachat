// ============================================================
//  DataChat v2 — Text-to-SQL Server
//  Primary AI: Groq (fast, free, reliable)
//  Fallback AI: OpenRouter (free models)
//  Database:    NeonDB PostgreSQL
// ============================================================
require("dotenv").config();

const http  = require("http");
const https = require("https");
const fs    = require("fs");
const path  = require("path");
const { Client } = require("pg");

// ── Config ────────────────────────────────────────────────
const GROQ_API_KEY       = process.env.GROQ_API_KEY;       // Primary (preferred)
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY; // Fallback
const NEON_CONNECTION    = process.env.NEON_CONNECTION;
const PORT               = process.env.PORT || 3000;

if (!NEON_CONNECTION) {
  console.error("❌  Missing NEON_CONNECTION in .env file.");
  process.exit(1);
}
if (!GROQ_API_KEY && !OPENROUTER_API_KEY) {
  console.error("❌  Need at least one AI key: GROQ_API_KEY or OPENROUTER_API_KEY");
  process.exit(1);
}
if (GROQ_API_KEY)       console.log("🤖  AI: Groq (primary)");
else                     console.log("🤖  AI: OpenRouter (fallback only)");

// ── Full DVD Rental Schema (gives AI exact column info) ───
const SCHEMA = `
DATABASE SCHEMA — DVD Rental (PostgreSQL)

actor          : actor_id, first_name, last_name, last_update
address        : address_id, address, address2, district, city_id, postal_code, phone, last_update
category       : category_id, name, last_update
city           : city_id, city, country_id, last_update
country        : country_id, country, last_update
customer       : customer_id, store_id, first_name, last_name, email, address_id, activebool, create_date, last_update, active
film           : film_id, title, description, release_year, language_id, rental_duration, rental_rate, length, replacement_cost, rating, last_update, special_features, fulltext
film_actor     : actor_id, film_id, last_update
film_category  : film_id, category_id, last_update
inventory      : inventory_id, film_id, store_id, last_update
language       : language_id, name, last_update
payment        : payment_id, customer_id, staff_id, rental_id, amount, payment_date
rental         : rental_id, rental_date, inventory_id, customer_id, return_date, staff_id, last_update
staff          : staff_id, first_name, last_name, address_id, email, store_id, active, username, last_update
store          : store_id, manager_staff_id, address_id, last_update

KEY RELATIONSHIPS:
- payment.customer_id  → customer.customer_id
- payment.staff_id     → staff.staff_id
- payment.rental_id    → rental.rental_id
- rental.inventory_id  → inventory.inventory_id
- rental.customer_id   → customer.customer_id
- inventory.film_id    → film.film_id
- inventory.store_id   → store.store_id
- film_actor.film_id   → film.film_id
- film_actor.actor_id  → actor.actor_id
- film_category.film_id    → film.film_id
- film_category.category_id → category.category_id
- customer.address_id  → address.address_id
- address.city_id      → city.city_id
- city.country_id      → country.country_id
`;

const SQL_SYSTEM_PROMPT = `You are a PostgreSQL expert for a DVD rental business.
Your ONLY job is to return a single valid SQL SELECT query — nothing else.
Rules:
- Return ONLY the SQL query. No explanation. No markdown. No backticks. No comments.
- Always use table aliases (e.g. c for customer, p for payment)
- Limit results to 100 rows unless the user asks for more
- Use ILIKE for case-insensitive text searches
- For revenue/money questions, use SUM(p.amount) from payment table
- For "most popular" questions, use COUNT with ORDER BY DESC

${SCHEMA}`;

const EXPLAIN_SYSTEM_PROMPT = `You are a business analyst assistant.
Given a question about a DVD rental database and the first few rows of query results, write a clear 2-3 sentence business insight summary.
Be specific about numbers. Speak plainly — your audience is business executives, not developers.
Do NOT mention SQL, tables, or technical terms. Start with a key finding.`;

// ── In-memory query history (last 20) ─────────────────────
const queryHistory = [];

function addToHistory(entry) {
  queryHistory.unshift(entry); // newest first
  if (queryHistory.length > 20) queryHistory.pop();
}

// ── Groq API call (fast free tier, OpenAI-compatible) ────
// Sign up: https://console.groq.com → API Keys
// Free: 14,400 req/day, 6,000 tokens/min
function callGroq(systemPrompt, userMessage, maxTokens = 500) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({
      model: "llama-3.3-70b-versatile", // Groq's fastest large model (free)
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user",   content: userMessage  }
      ],
      temperature: 0.1,
      max_tokens:  maxTokens
    });

    const req = https.request({
      hostname: "api.groq.com",
      path:     "/openai/v1/chat/completions",
      method:   "POST",
      headers: {
        "Content-Type":   "application/json",
        "Authorization":  "Bearer " + GROQ_API_KEY,
        "Content-Length": Buffer.byteLength(body)
      }
    }, (res) => {
      let data = "";
      res.on("data", chunk => data += chunk);
      res.on("end", () => {
        try {
          const parsed = JSON.parse(data);
          if (parsed.error) return reject(new Error("Groq: " + (parsed.error.message || "error")));
          const text = parsed.choices?.[0]?.message?.content?.trim();
          if (!text) return reject(new Error("Groq: Empty response"));
          resolve(text);
        } catch (e) { reject(e); }
      });
    });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

// ── Free models to try in order (fallback chain) ─────────
// Verified via GET /api/v1/models (openrouter.ai/models?q=free)
const FREE_MODELS = [
  "meta-llama/llama-3.3-70b-instruct:free",   // Best for SQL — Llama 3.3 70B
  "deepseek/deepseek-v4-flash:free",          // DeepSeek V4 Flash — fast & capable
  "qwen/qwen3-next-80b-a3b-instruct:free",    // Qwen3 80B — excellent reasoning
  "google/gemma-4-31b-it:free",              // Google Gemma 4 31B
  "nvidia/nemotron-3-super-120b-a12b:free",  // NVIDIA 120B — large fallback
  "liquid/lfm-2.5-1.2b-instruct:free"        // Tiny fast model — last resort
];

// ── Single OpenRouter request (one model attempt) ─────────
function openRouterRequest(model, systemPrompt, userMessage, maxTokens) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user",   content: userMessage  }
      ],
      temperature: 0.1,
      max_tokens: maxTokens
    });

    const req = https.request({
      hostname: "openrouter.ai",
      path: "/api/v1/chat/completions",
      method: "POST",
      headers: {
        "Content-Type":   "application/json",
        "Authorization":  "Bearer " + OPENROUTER_API_KEY,
        "HTTP-Referer":   "http://localhost:" + PORT,
        "X-Title":        "DataChat",
        "Content-Length": Buffer.byteLength(body)
      }
    }, (res) => {
      let data = "";
      res.on("data", chunk => data += chunk);
      res.on("end", () => {
        try {
          const parsed = JSON.parse(data);
          // 429 rate-limit OR model not found → try next model
          const isRetryable = res.statusCode === 429 || parsed.error?.code === 429
            || (parsed.error?.message || "").includes("No endpoints found")
            || (parsed.error?.message || "").includes("rate-limited")
            || (parsed.error?.message || "").includes("temporarily unavailable");
          if (isRetryable) {
            return reject(Object.assign(new Error("rate_limited"), { rateLimited: true }));
          }
          if (parsed.error) return reject(new Error(parsed.error.message || "OpenRouter error"));
          const text = parsed.choices?.[0]?.message?.content?.trim();
          if (!text) return reject(new Error("Empty AI response"));
          resolve({ text, model });
        } catch (e) { reject(e); }
      });
    });

    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

// ── Master AI caller: Groq first, then OpenRouter models ──
async function callAI(systemPrompt, userMessage, maxTokens = 500) {
  // 1. Try Groq (fastest, most reliable free option)
  if (GROQ_API_KEY) {
    try {
      const text = await callGroq(systemPrompt, userMessage, maxTokens);
      return text;
    } catch (err) {
      console.warn("  ⚠ Groq failed:", err.message, "— trying OpenRouter...");
    }
  }

  // 2. Fall back to OpenRouter free models
  if (!OPENROUTER_API_KEY) {
    throw new Error("AI unavailable. Check your GROQ_API_KEY or OPENROUTER_API_KEY in .env");
  }
  for (const model of FREE_MODELS) {
    try {
      const result = await openRouterRequest(model, systemPrompt, userMessage, maxTokens);
      console.log(`  ↳ Used OpenRouter model: ${model}`);
      return result.text;
    } catch (err) {
      if (err.rateLimited) {
        console.warn(`  ⚠ Rate-limited: ${model} — trying next...`);
        continue;
      }
      throw err;
    }
  }
  throw new Error("All AI providers are temporarily unavailable. Try again in 1-2 minutes, or get a Groq API key at console.groq.com (free, much more reliable).");
}

// Keep old name as alias for compatibility
const callOpenRouter = callAI;

// ── SQL Generator ─────────────────────────────────────────
async function generateSQL(question) {
  const raw = await callOpenRouter(SQL_SYSTEM_PROMPT, question, 500);
  // Strip any accidental markdown, think-tags, or extra text
  const sql = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```sql|```/gi, "")
    .replace(/^[^S]*?(SELECT|WITH|INSERT|UPDATE|DELETE)/i, "$1") // trim non-SQL prefix
    .trim();
  if (!sql.toUpperCase().startsWith("SELECT") && !sql.toUpperCase().startsWith("WITH")) {
    throw new Error("AI returned non-SELECT query. Please rephrase your question.");
  }
  return sql;
}

// ── AI Result Explainer ───────────────────────────────────
async function explainResults(question, fields, rows) {
  if (!rows || rows.length === 0) return null;
  // Send only a sample (max 5 rows) to keep tokens low
  const sample = rows.slice(0, 5);
  const preview = JSON.stringify({ columns: fields, sample_rows: sample }, null, 2);
  const prompt = `Business question: "${question}"\n\nQuery results (${rows.length} total rows):\n${preview}`;
  try {
    const explanation = await callOpenRouter(EXPLAIN_SYSTEM_PROMPT, prompt, 200);
    return explanation;
  } catch (e) {
    console.warn("Explanation failed (non-fatal):", e.message);
    return null;
  }
}

// ── Database Query ─────────────────────────────────────────
async function queryDB(sql) {
  const client = new Client({ connectionString: NEON_CONNECTION });
  await client.connect();
  try {
    const result = await client.query(sql);
    return {
      rows:     result.rows,
      fields:   result.fields.map(f => f.name),
      rowCount: result.rowCount
    };
  } finally {
    await client.end();
  }
}

// ── CSV Converter ──────────────────────────────────────────
function toCSV(fields, rows) {
  const escape = val => {
    const s = String(val ?? "");
    return s.includes(",") || s.includes('"') || s.includes("\n")
      ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = fields.map(escape).join(",");
  const body   = rows.map(row => fields.map(f => escape(row[f])).join(",")).join("\n");
  return header + "\n" + body;
}

// ── HTTP Server ───────────────────────────────────────────
http.createServer(async (req, res) => {
  // CORS headers (allow team to access from any origin)
  res.setHeader("Access-Control-Allow-Origin",  "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") { res.writeHead(200); return res.end(); }

  // ── GET / — Serve HTML UI ──────────────────────────────
  if (req.method === "GET" && req.url === "/") {
    fs.readFile(path.join(__dirname, "index.html"), (err, data) => {
      if (err) { res.writeHead(404); return res.end("Not found"); }
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(data);
    });
    return;
  }

  // ── POST /chat — Main Q&A endpoint ────────────────────
  // Returns SQL + results immediately; explanation loads async via /explain/:id
  if (req.method === "POST" && req.url === "/chat") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", async () => {
      const startTime = Date.now();
      try {
        const { question } = JSON.parse(body);
        if (!question?.trim()) throw new Error("Please type a question.");
        console.log("\n📝  Question:", question);

        const sql = await generateSQL(question);
        console.log("🔍  SQL:", sql);

        const dbResult = await queryDB(sql);
        console.log(`✅  Rows: ${dbResult.rowCount}`);

        const entry = {
          id:           Date.now(),
          question,
          sql,
          rowCount:     dbResult.rowCount,
          fields:       dbResult.fields,
          rows:         dbResult.rows,
          explanation:  null, // loaded async via /explain/:id
          durationMs:   Date.now() - startTime,
          timestamp:    new Date().toISOString()
        };
        addToHistory(entry);

        // Respond immediately — don't wait for explanation
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: true, ...entry }));

        // Kick off explanation in background (updates the stored entry)
        explainResults(question, dbResult.fields, dbResult.rows).then(explanation => {
          const stored = queryHistory.find(e => e.id === entry.id);
          if (stored) stored.explanation = explanation;
          if (explanation) console.log("💡  Explanation ready for query", entry.id);
        }).catch(() => {});

      } catch (err) {
        console.error("❌  Error:", err.message);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
    });
    return;
  }

  // ── GET /explain/:id — Poll for AI explanation ────────
  if (req.method === "GET" && req.url.startsWith("/explain/")) {
    const id    = parseInt(req.url.replace("/explain/", ""), 10);
    const entry = queryHistory.find(e => e.id === id);
    res.writeHead(200, { "Content-Type": "application/json" });
    if (!entry) return res.end(JSON.stringify({ ready: false }));
    res.end(JSON.stringify({ ready: !!entry.explanation, explanation: entry.explanation || null }));
    return;
  }

  // ── GET /history — Last 20 queries ───────────────────
  if (req.method === "GET" && req.url === "/history") {
    res.writeHead(200, { "Content-Type": "application/json" });
    // Return lightweight version (no full row data to keep response small)
    const light = queryHistory.map(({ id, question, rowCount, durationMs, timestamp }) =>
      ({ id, question, rowCount, durationMs, timestamp })
    );
    res.end(JSON.stringify(light));
    return;
  }

  // ── GET /export/:id — Download CSV ────────────────────
  if (req.method === "GET" && req.url.startsWith("/export/")) {
    const id = parseInt(req.url.replace("/export/", ""), 10);
    const entry = queryHistory.find(e => e.id === id);
    if (!entry) { res.writeHead(404); return res.end("Query not found"); }
    const csv = toCSV(entry.fields, entry.rows);
    const filename = `datachat-export-${id}.csv`;
    res.writeHead(200, {
      "Content-Type":        "text/csv",
      "Content-Disposition": `attachment; filename="${filename}"`
    });
    res.end(csv);
    return;
  }

  res.writeHead(404);
  res.end("Not found");

}).listen(PORT, () => {
  console.log("🎬  DataChat v2 running at http://localhost:" + PORT);
  console.log("    Press Ctrl+C to stop");
});
