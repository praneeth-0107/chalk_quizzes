# Chalk: Claude writes the quiz, Chalk runs the classroom

**Chalk** is a quiz host for teachers and trainers that runs on the customer's own Claude, with **no AI inside**.

- The teacher asks Claude: *"Make a 10-question quiz on fractions for Grade 4 in Chalk."*
- Claude writes the questions, wrong answers and explanations, then calls Chalk's MCP tool `create_quiz`.
- The quiz **appears live** in the teacher's dashboard (no refresh needed). The teacher edits anything, then publishes.
- Students open **one share link** (no account needed), take the quiz on any device and get graded instantly with explanations.
- The teacher sees results question by question. Then they ask Claude *"what did they struggle with?"*. Claude reads the results through `get_quiz_results` and writes the follow-up quiz. **The loop closes.**

| Claude does (paid for by the customer's Claude plan) | Chalk does (we only pay for hosting) |
|---|---|
| Writes questions at the right level | Hosts quizzes at a public link, 24/7 |
| Writes believable wrong answers and explanations | Grades every attempt the same way, instantly |
| Reads results and plans the re-teach | Stores every answer and computes per-question analytics |
| | Lets people edit everything, with a history of who changed what (Claude or You) |

There are no OpenAI, Anthropic or other AI keys or SDK calls anywhere in this codebase. Grading is plain code: an exact option match, or for short answers a match that ignores case and punctuation.

---

## Run locally

```bash
npm install
npm start            # http://localhost:3000
```

Demo login: **demo@chalk.quiz / chalk-demo** (or click "Try the demo account" on the home page).
The demo classroom's MCP link is shown on its **Connect Claude** page.

Smoke test (talks to the server over MCP exactly as Claude does, then plays a student):

```bash
KEY=<your mcp key> BASE=http://localhost:3000 npm test
```

## Connect it to Claude

1. Log in → **Connect Claude** → copy your private link (`https://<host>/mcp/ck_…`).
2. **claude.ai / Claude Desktop:** Settings → Connectors → *Add custom connector* → paste the link → Add.
   In a chat, make sure **Chalk** is turned on in the tools menu.
3. **Claude Code:** `claude mcp add --transport http chalk https://<host>/mcp/ck_…`
4. Ask: *"Make a 6-question quiz in Chalk on the solar system for Grade 6, with explanations."* Keep the dashboard open and watch it appear.

### MCP tools

| Tool | What it does |
|---|---|
| `create_quiz` | New quiz (multiple choice, true/false, short answer) with explanations, time limit and pass mark. Draft by default. |
| `list_quizzes` | All quizzes with status, attempts and average score |
| `get_quiz` | Full quiz including the teacher's manual edits |
| `update_quiz` | Change fields or replace the question list |
| `add_questions` | Append questions |
| `set_quiz_status` | Publish (`live`) or close (`draft`) |
| `get_quiz_results` | Averages, pass rate, per-question accuracy, most common wrong answers |

Transport: Streamable HTTP, stateless, at `POST /mcp/<key>` (or `POST /mcp` with `Authorization: Bearer <key>`).

## Deploy (to get it live on the internet)

Chalk has two storage modes and picks one automatically:

- **Redis mode** (used when `KV_REST_API_URL` + `KV_REST_API_TOKEN`, or `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`, are set): data lives in Upstash Redis. This is what Vercel needs, because serverless functions have no lasting disk.
- **File mode** (otherwise): data is a single JSON file in `DATA_DIR`. Use it locally or on any host with a persistent disk.

**Vercel:**
1. Import the GitHub repo in Vercel. `vercel.json` sets the Express preset. No build step is needed.
2. Project → **Storage** → **Create** → **Upstash for Redis** (free tier) → connect it to the project. This adds the `KV_REST_API_*` variables.
3. Optional: add `DEMO_MCP_KEY` so the demo classroom has a stable MCP link.
4. Redeploy. Check `https://<project>.vercel.app/healthz`; it shows `"storage":"redis"` when Redis is connected.

**Other hosts:**

- **Render:** push to GitHub → render.com → New → Blueprint → pick the repo (`render.yaml` is included).
- **Railway / Fly.io:** use the `Dockerfile`, mount a volume at `/data`.

| Env var | Purpose |
|---|---|
| `PORT` | HTTP port (default 3000) |
| `DATA_DIR` | Where `db.json` lives (default `./data`) |
| `PUBLIC_URL` | Optional. Base URL used in links that Claude returns (auto-detected otherwise) |
| `DEMO_MCP_KEY` | Optional. Fixed MCP key for the demo account, so reviewers get a stable link |
| `DEMO_EMAIL`, `DEMO_PASSWORD` | Optional. Override the demo login |

## Project layout

```
server.js        Express app: pages, REST API for the dashboard and students, MCP endpoint
src/mcp.js       The 7 MCP tools Claude can use
src/quiz.js      Validation, grading and analytics (deterministic, no AI)
src/auth.js      Accounts (scrypt), sessions, per-teacher MCP keys
src/store.js     JSON-file persistence with atomic writes
src/seed.js      Demo classroom with a sample quiz and attempts
public/          Landing page, teacher dashboard (SPA), student quiz page
test/smoke.js    End-to-end MCP + grading test
```
