# WeLearn by Aspira — v2

A web app (works on any phone or computer browser, can be added to the home screen) for:

Three simple tabs:

| Tab | Inside |
|---|---|
| **🎬 Courses** | Every course with all its videos listed underneath. Skipping ahead is blocked until a video has been watched once, and the quiz opens when the video ends. |
| **📝 Quiz** | **Video quizzes** (every quiz linked to a video, filtered into To do, Locked and Completed, one attempt each) and **Live quiz** (enter the 6-digit code the host gives you to join). |
| **🏆 Leaderboard** | **Quarter** (resets 1 Apr / 1 Jul / 1 Oct / 1 Jan), **Financial year** (resets 1 April), and **Live quizzes** (results of each live quiz). Past periods stay viewable. |

Your **profile** (photo, details, points, history) opens from your photo in the top-right corner.

**Admin / Host area** (`/admin`): manage courses and videos, build video quizzes, create and host live quizzes
(Excel/CSV import with the same columns as the current site), see results, allow retakes, export to Excel, and manage user roles.

---

## How the leaderboards reset

Every point earned is saved with its **quarter** (e.g. `FY2026-27-Q3`) and **financial year** (`FY2026-27`) in India time.
The leaderboard adds up only the current period, so it starts from zero at 00:00 IST on 1 Apr, 1 Jul, 1 Oct and 1 Jan
(and the FY board on 1 April). Nothing is deleted, so the dropdown on the Leaderboard page shows earlier quarters and years.

Points:
- **Video quiz:** points per correct answer (default 100, set per quiz).
- **Live quiz:** 500–1000 per correct answer depending on speed (set per quiz). A per-quiz switch controls whether it counts towards the leaderboards.

---

## Deploy with Google AI Studio

See **AI_STUDIO_PROMPT.md**: import this repo from GitHub, paste the prompt, add secrets, then publish to Cloud Run.

## Deploy on Render (about 20 minutes)

1. **Put the code on GitHub.** Create a private repository and upload this folder (everything except `node_modules`).
2. **Render Dashboard → New → Blueprint →** pick the repository. Render reads `render.yaml` and creates:
   - `welearn` web service (Starter, about $7/month, Singapore region)
   - `welearn-db` PostgreSQL (basic-256mb, about $7/month)
3. Render asks for the values marked *sync: false*:
   | Variable | Example |
   |---|---|
   | `ADMIN_EMAILS` | `hitesh.bhanushali@aspiradiagnostics.com` (comma-separate several) |
   | `SMTP_HOST` / `SMTP_USER` / `SMTP_PASS` | Email account that sends sign-up codes (see below) |
   | `MAIL_FROM` | `WeLearn by Aspira <welearn@aspiradiagnostics.com>` |
4. Click **Apply**. When the deploy is live, open the `.onrender.com` URL, **Create your profile** with an
   ADMIN_EMAILS address, and you'll have the Admin tab.
5. (Optional) **Settings → Custom Domains** to use e.g. `welearn.aspiradiagnostics.com`.

### Email for sign-up codes (SMTP)
Employees verify their company email with a 6-digit code. Any SMTP account works:
- **Microsoft 365:** `smtp.office365.com`, port 587, a mailbox such as welearn@aspiradiagnostics.com
  (your IT team may need to enable "Authenticated SMTP" for that mailbox).
- **Google Workspace:** `smtp.gmail.com`, port 587, an App Password.
- **Brevo / SendGrid / Amazon SES:** use their SMTP details.

Until email is set up, sign-up shows "Email sending isn't set up". For a **short trial only**, you can add the environment variable
`SHOW_CODES_ON_SCREEN=true` so the code appears on screen. Remove it once SMTP works, because otherwise
anyone could register with any @aspiradiagnostics.com address.

---

## Using it

**Add training videos**
1. Upload the video to YouTube as **Unlisted**.
2. Admin → **Courses & quizzes** → *New course* → *Add video* → paste the YouTube link.
3. Click **+ Quiz** on the video. Type questions or import them from Excel/CSV, tick the correct answer, and set points and pass mark.

**Run a live quiz**
1. Admin (or Host) → **Live quizzes** → *Create live quiz* → import Excel/CSV or paste from Excel.
   Columns: `Question, Option A … Option F, Answer, Time, Image, Explanation`. Answer can be A–F, 1–6 or the option text.
   Download the template from the import box.
2. **Save & host now** opens the host screen. Put it on a projector or share your screen.
3. Give players the 6-digit code. They open **Quiz → Live quiz** and enter it, or scan the QR code. Only people with the code can join, and joining closes when you press **Start**.
4. Host controls: **Start**, **Show answer / Next question** (skip ahead), **Auto-advance** on/off, **End**, and click a name in the lobby to remove that player.
5. Afterwards: **Results** (export CSV) or **Run again** with a new code.

**Roles** (Admin → Users): *Employee*, *Host* (can create and run live quizzes) and *Admin* (everything). You can also disable leavers' accounts there.

**Retakes:** Admin → Results → *Allow retake* removes that attempt and its points.

---

## Good to know

- Run **one instance** of the web service: live quiz state is held in memory (render.yaml sets this).
  If the server restarts during a live quiz, that game is lost and goes back to "Ready", so just host it again.
  Restarts only happen when you deploy, so don't deploy during a live session.
- A video counts as watched at 90%. Playback speed can still be changed.
- Photos are resized to 256 px in the browser and stored in the database.
- Data is in Render PostgreSQL, which has daily backups on paid plans.

## Run locally (developers)

```bash
cp .env.example .env            # set DATABASE_URL to a local Postgres
npm install && npm run build    # builds the web app into client/dist
npm run dev                     # http://localhost:3000
npm test                        # end-to-end API + live quiz test (server must be running; BASE=http://localhost:3000)
```
For front-end work, run `npm run dev:client` as well (Vite on :5173 proxies to :3000).

```
server/            Express API, Socket.IO live engine, PostgreSQL schema
  index.js         entry point
  auth.js          sign-up (email code), login, roles
  periods.js       financial year / quarter logic (IST)
  routes/          learn (courses, video quizzes), me (profile, leaderboards), admin, live
  live/engine.js   live quiz game engine
client/            React web app (Vite)
  src/pages/       Courses, Course, Lesson, TakeQuiz, Result, VideoQuizzes, Live, LivePlay, Leaderboard, Profile
  src/pages/admin/ Admin area + HostScreen
render.yaml        Render Blueprint
test/              API test + demo data seeder
```
