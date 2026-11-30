# Make WeLearn live with Google AI Studio

The app is already complete and tested. AI Studio only needs to **run and deploy it**, not rebuild it.
That keeps the token usage small.

## Steps (about 15 minutes)

1. **Put the code on GitHub**
   - github.com → **New repository** → name `welearn` → **Private** → Create.
   - On the empty repo page, click **uploading an existing file** and drag in **everything inside the `welearn2` folder**
     (the `client`, `server` and `test` folders plus the files next to them). Click **Commit changes**.
2. **Import into AI Studio**
   - aistudio.google.com → **Build** → click **+** in the prompt box → **Import from GitHub** → choose `welearn`.
3. **Paste the prompt below** and send it.
4. When the agent offers a database (Cloud SQL for PostgreSQL), accept it.
5. Add these in **Settings → Secrets**:
   | Name | Value |
   |---|---|
   | `JWT_SECRET` | any long random text (40+ characters) |
   | `ADMIN_EMAILS` | `hitesh.bhanushali@aspiradiagnostics.com` |
   | `ALLOWED_EMAIL_DOMAINS` | `aspiradiagnostics.com` |
   | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | your email account details, so sign-up codes get sent |
   | `SHOW_CODES_ON_SCREEN` | `true` **only for a first trial without email**. Delete it afterwards. |
6. Try it in the preview, then click **Publish / Deploy to Cloud Run**.
7. Open the live link, sign up with the ADMIN_EMAILS address, and you have the Admin tab.

---

## Prompt to paste into AI Studio

```
This repository is a finished, tested app ("WeLearn by Aspira"). Do NOT rewrite, restyle,
refactor or convert it to another framework/language. Only make the minimum changes needed
to run it here and deploy it to Cloud Run.

Stack (keep it): Node.js 20+ Express server (server/index.js) + Socket.IO for live quizzes,
PostgreSQL via the "pg" package, React + Vite front end in /client (built into client/dist and
served by Express). Tables are created automatically on startup from server/schema.sql.

Do this:
1. Provision a PostgreSQL database (Cloud SQL for PostgreSQL) and connect it. The server reads
   either DATABASE_URL, or PGHOST / PGPORT / PGUSER / PGPASSWORD / PGDATABASE
   (PGHOST may be a /cloudsql/<instance> socket path). Set PGSSL=true only if SSL is required.
2. Install with `npm install`, build with `npm run build`, start with `npm start`.
   The server listens on process.env.PORT (default 3000) and serves the built front end.
   Health check: GET /healthz.
3. Secrets JWT_SECRET, ADMIN_EMAILS, ALLOWED_EMAIL_DOMAINS, SMTP_HOST, SMTP_PORT, SMTP_USER,
   SMTP_PASS, MAIL_FROM, SHOW_CODES_ON_SCREEN are read from environment variables. Set NODE_ENV=production.
4. For Cloud Run deployment: maximum instances = 1 (live quiz state is kept in memory),
   request timeout = 3600 seconds (WebSockets), session affinity on, minimum instances = 1
   if allowed (so live quizzes are not interrupted by cold starts).
5. Do not add Firebase Auth or Google Sign-In; the app already has its own email + password
   login with email verification codes.

When it runs, show me the preview. If something fails, fix only that specific error and tell
me what you changed.
```

---

## If something goes wrong

| What you see | What to do |
|---|---|
| "Database not configured" | Ask the agent: *"Connect the Cloud SQL PostgreSQL database and set PGHOST, PGUSER, PGPASSWORD, PGDATABASE."* |
| "Email sending isn't set up" on sign-up | Add the SMTP secrets, or for a quick trial add `SHOW_CODES_ON_SCREEN=true`. |
| Live quiz players drop or get split up | Ask: *"Set Cloud Run max instances to 1, timeout 3600s and session affinity on."* |
| The agent starts redesigning the app | Reply: *"Stop. Revert those changes. Only fix deployment issues; don't change the app."* |
