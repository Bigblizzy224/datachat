# 🎬 DataChat v2 — Text-to-SQL for DVD Rental

Ask your database questions in plain English. Powered by **OpenRouter AI** + **NeonDB PostgreSQL**.

---

## ✨ Features

| Feature | Description |
|---|---|
| **Natural Language Queries** | Type any question, get SQL + results instantly |
| **AI Business Insights** | Every result includes a plain-English summary for executives |
| **CSV Export** | Download any result as a spreadsheet with one click |
| **Query History** | Replay your last 20 queries from the History panel |
| **Full Schema Awareness** | AI knows all 15 tables and their exact columns |
| **Safe by Design** | Only SELECT queries allowed — no data can be deleted |

---

## 🛠️ How It Works (Learning Guide)

```
You type a question
       ↓
  server.js sends it to OpenRouter AI (free Llama 3.3 70B model)
       ↓
  AI returns a PostgreSQL SELECT query
       ↓
  server.js runs the query on your NeonDB database
       ↓
  AI writes a 2-sentence business insight about the results
       ↓
  Results + SQL + insight shown in the browser
```

---

## 🔑 APIs & Services You Need

### 1. OpenRouter (AI — FREE)
- **What it does:** Routes your text to powerful free AI models
- **Sign up:** https://openrouter.ai
- **Get your key:** Dashboard → API Keys → Create Key
- **Free models used:** `meta-llama/llama-3.3-70b-instruct:free`
- **Cost:** Free tier = ~20 requests/minute, plenty for a small team

### 2. NeonDB (Database — FREE)
- **What it does:** Hosts your PostgreSQL DVD rental database in the cloud
- **Sign up:** https://neon.tech
- **Get connection string:** Your project → Connection Details → copy "Connection string"
- **Free tier:** 0.5 GB storage, always free

### 3. GitHub (Code hosting — FREE)
- **What it does:** Stores your code so Render can deploy it
- **Sign up:** https://github.com
- **Used for:** Render.com reads your code from here

### 4. Render.com (Deployment — FREE)
- **What it does:** Runs your server in the cloud so your TEAM can access it
- **Sign up:** https://render.com
- **Free tier:** 750 hours/month (enough for 24/7 running)

---

## 🚀 Run Locally (Your Machine)

### Prerequisites
- Node.js 18+ installed (download: https://nodejs.org)
- Git (optional but recommended)

### Steps

```bash
# 1. Navigate to the project folder
cd C:\Users\USER\datachat

# 2. Install dependencies
npm install

# 3. Set up your environment variables
# The .env file already exists with your credentials
# (Never share or commit this file!)

# 4. Start the server
npm start

# 5. Open your browser
# http://localhost:3000
```

---

## 🌐 Deploy for Team Access (Render.com)

This makes the app accessible to your team via a public URL — **no installation needed**, just a browser.

### Step 1: Push to GitHub

```bash
# In your datachat folder:
git init
git add .
git commit -m "DataChat v2 — Text to SQL interface"

# Create a new repo on github.com, then:
git remote add origin https://github.com/YOUR-USERNAME/datachat.git
git push -u origin main
```

> ⚠️ The `.gitignore` file ensures `.env` is NEVER uploaded to GitHub.

### Step 2: Deploy on Render.com

1. Go to https://render.com → Sign up with GitHub
2. Click **New** → **Web Service**
3. Connect your GitHub repo (`datachat`)
4. Fill in these settings:
   - **Name:** datachat
   - **Runtime:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
5. Scroll down to **Environment Variables** and add:
   ```
   OPENROUTER_API_KEY = sk-or-v1-your-key-here
   NEON_CONNECTION   = postgresql://your-connection-string
   ```
6. Click **Create Web Service**
7. Wait ~3 minutes for first deploy
8. Your URL will be: `https://datachat-xxxx.onrender.com`

### Step 3: Share with Team

Just send them the Render URL! They open it in any browser — no login, no install.

---

## 📁 File Structure

```
datachat/
├── .env              ← Your secrets (NEVER commit this)
├── .env.example      ← Template for teammates
├── .gitignore        ← Keeps .env out of GitHub
├── package.json      ← Project config & dependencies
├── server.js         ← Backend: AI calls, DB queries, API endpoints
├── index.html        ← Frontend: Chat UI, tables, history
├── render.yaml       ← Render.com deployment config
└── README.md         ← This file
```

---

## 🔌 API Endpoints

| Endpoint | Method | What It Does |
|---|---|---|
| `GET /` | GET | Serves the chat UI |
| `POST /chat` | POST | Takes question → returns SQL + results + insight |
| `GET /history` | GET | Returns last 20 queries (lightweight) |
| `GET /export/:id` | GET | Downloads results as CSV file |

---

## 💬 Example Questions

**For Executives:**
- "What is our total revenue?"
- "Which store performs better?"
- "Who are our top 10 customers?"
- "What is the most popular film genre?"

**For Analysts:**
- "Show revenue by month for all time"
- "Which films have never been rented?"
- "Average rental duration by category"
- "Customers who rented more than 30 films"

**For Operations:**
- "How many films are available in store 1?"
- "Which staff member processed the most rentals?"
- "Films due for return this week"

---

## 🔒 Security Notes

- Only **SELECT** queries are allowed — the app rejects anything that modifies data
- Your `.env` file is gitignored and never leaves your machine
- NeonDB credentials live only in environment variables
- For production with sensitive data, consider adding a login page

---

## 📖 Open Source Tools Used

| Tool | License | Purpose |
|---|---|---|
| Node.js | MIT | JavaScript runtime |
| pg (node-postgres) | MIT | PostgreSQL client |
| dotenv | BSD-2 | Environment variables |
| OpenRouter | API | AI model gateway |
| NeonDB | Proprietary | Serverless PostgreSQL |
