# IBOSS CBT: Computer-Based Test Platform

A web app where an admin creates timed multiple-choice exams and students take them. The server owns the clock, the grading and the answer key. The browser only displays.

**Live app:** https://iboss-cbt-system.vercel.app/login
**API:** https://iboss-project-1.onrender.com

> The backend runs on a free Render plan and sleeps when idle. The first request after a pause can take up to a minute. If the first login fails or hangs, wait and try again.

- **Backend:** NestJS + TypeScript, PostgreSQL (Neon), TypeORM. See [backend/README.md](backend/README.md).
- **Frontend:** React + Vite + TypeScript, react-router-dom, built-in `fetch`. See [frontend/README.md](frontend/README.md).
- **Repo layout:** `backend/` and `frontend/`, each with its own README. This file is the overview and the quick start.

Markers used while drafting: **[VERIFY]** means check against the code, **[TODO]** means not done yet. Remove all of them before submitting.

---

## 1. What it does

**Admin**

- Logs in and lands on an admin dashboard with summary tiles and every exam, with its state (Draft, Released, Locked).
- Creates an exam (title, duration, pass mark), then adds, edits and deletes questions while the exam is not locked.
- Releases the exam to students. Drafts are never visible to students.
- Sees every student's result for an exam (backend routes in section 8; frontend results screen **[TODO or keep as a known limitation]**).

**Student**

- Registers, logs in, and lands on a dashboard with summary tiles and the released exams as cards.
- Each exam card shows **Start exam**, **Resume exam** (an attempt is in progress) or **View result** (the attempt is closed). This uses `GET /sessions` **[VERIFY built and deployed]**.
- Starts an exam and gets the questions in a personal shuffled order, with a countdown that comes from the server.
- Saves answers as they go, and can change them until time is up.
- Refreshing the page or losing the connection loses nothing: the session, the saved answers and the remaining time are restored from the server.
- Is auto-submitted at 00:00, or submits manually after a confirmation that warns about unanswered questions.
- Sees a result: score, percentage, pass or fail, and a per-question breakdown.

Both roles use a console layout: a title banner, a left sidebar with Dashboard and Profile, and the signed-in user's name and role with a Log out button. The profile page shows the name, email and role.

---

## 2. How the required behaviours are met

| Requirement                                 | How it is done                                                                                                                                                                                                                                                 |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Correct answers never reach the student     | Students only ever receive `StudentQuestionDto` (`id`, `text`, `options`), built field by field with no object spread. The stored `correctIndex` never appears in a student response until the result, after the session is closed.                            |
| Server-side timer                           | Every time check reads the server clock through one service (`CommonService.now()`). `expires_at` is set once at session start and never changes. The browser countdown is display only and re-syncs from `remainingSeconds` on load and on every answer save. |
| Survives refresh and connection loss        | The session, its question order and every saved answer live in PostgreSQL. `GET /sessions/:id` rebuilds the full screen state. Starting again returns the existing session with the original `expires_at`.                                                     |
| Auto-submit at 00:00                        | The browser submits when the countdown reaches zero. The server then decides on time or late (see below). Sessions never submitted are closed as `EXPIRED` the next time anyone reads them.                                                                    |
| Question navigator (answered vs unanswered) | `answers` in the session response maps each answered question id to the chosen option. The frontend marks a question answered when its id is a key in `answers`, so option A (index 0) counts correctly.                                                       |
| Server-side grading                         | `GradingService` is a pure function. It runs on the server when a session is submitted or its result is read. The browser never computes a score.                                                                                                              |
| Results summary                             | Score, total, percentage, pass or fail, status, and a per-question breakdown.                                                                                                                                                                                  |

### Time rules

- A save after `expires_at` is rejected with 409.
- A submit within **10 seconds** after `expires_at` (the grace window, `GRACE_SECONDS`) is stored as `SUBMITTED`.
- A later submit is accepted, stored as `EXPIRED`, and graded on whatever was saved. There is no separate "submitted late" status: the timer classifies the submit as late, and the service stores that as `EXPIRED`.
- A session never submitted is closed as `EXPIRED` when next read, and is graded on whatever was saved.

### Session statuses

The database enum is `IN_PROGRESS`, `SUBMITTED`, `EXPIRED` and `ABANDONED`, in uppercase. The API sends them exactly like that and the frontend uses the same values. `ABANDONED` is defined but never set by any code.

### Grading rules (deliberate simplifications)

- **Equal marks:** every question is worth 1 point.
- Score is the number of correct answers. An unanswered question counts as wrong.
- Percentage is `score / total * 100`, rounded to 2 decimals for display only.
- Pass is decided with whole numbers: `score * 100 >= passMarkPercent * totalQuestions`. No floating-point comparison, so an exact pass mark always passes.

---

## 3. Backend architecture

```
backend/src
  common/     CommonService (the one clock), error filter, health check
  users/      users, GET /users/me
  auth/       login, tokens, JwtAuthGuard, RolesGuard, @Roles, @CurrentUser
  exams/      exams (admin and student views)
  questions/  questions (admin only), student-safe projection
  sessions/   sessions, answers, submit, results (student and admin)
  timer/      TimerService: expiry, grace window, remaining time
  grading/    GradingService: pure scoring
  tokens/     Issuing tokens, token rotation
```

**Dependencies run one way, with no cycles:**
`sessions → timer, grading, exams, questions, users`, `questions → exams`, `timer → common`.
Controllers hold no business rules. Time rules live only in `TimerService`, and scoring only in `GradingService`, so both are unit-tested with no database. Student and admin results share one private grading helper in `SessionsService`, so both always show the same numbers.

**Data model (6 tables):** `user`, `exams`, `questions`, `exam_session`, `answers`, `refresh_tokens`. The table names are not consistent (`user` and `exam_session` are singular, the rest plural), because TypeORM derived them from the entity names.

- `exams.is_released` controls student visibility. New exams are drafts.
- `exams.is_locked` becomes true when the first session starts, and freezes the exam and its questions.
- `exam_session` has `UNIQUE(user_id, exam_id)`: one attempt per student per exam. It also stores `question_order` (shuffled once, at start) and `total_questions`.
- `answers` has `UNIQUE(session_id, question_id)`: saving again overwrites.

**Transactions:** session start (check questions, lock exam, create session) is one transaction, so an exam is never locked without a session or the reverse. Save-answer and submit take a row lock on the session, so a late answer cannot slip in while grading, and a repeated submit returns the same result.

---

## 4. Frontend

React + Vite + TypeScript. Routing with `react-router-dom`, network calls with the built-in `fetch`, plain CSS in one shared stylesheet. No UI library. The details (structure, how the countdown and token refresh work, deployment, limitations) are in [frontend/README.md](frontend/README.md).

### 4.1 Routes

| Path                   | Page                                                      | Who      |
| ---------------------- | --------------------------------------------------------- | -------- |
| `/login`, `/register`  | Login, register                                           | public   |
| `/dashboard`           | Students see their exams. Admins see the admin dashboard. | any user |
| `/profile`             | Name, email, role, Log out                                | any user |
| `/sessions/:id`        | The exam screen (restored from the server on reload)      | student  |
| `/sessions/:id/result` | Result and breakdown                                      | student  |
| `/admin/exams/new`     | Create exam                                               | admin    |
| `/admin/exams/:id`     | Manage an exam: edit, delete, and its questions           | admin    |

`/exams` and unknown paths redirect to `/dashboard`. The role-based routing in the frontend is a convenience only: the server enforces every rule with 401 and 403.

### 4.2 Key decisions

- **One API client.** `request()` in `api/client.ts` is the only place that calls `fetch`. It throws a typed `ApiError` carrying the HTTP status, so screens can tell 409 (time is up), 404 and a network failure apart.
- **Expired access token during an exam.** The access token lives 15 minutes and an exam can last longer. On a 401 the client calls `POST /auth/refresh` once, saves the new tokens and repeats the request. The refresh token is rotated on every refresh, so all waiting requests share one refresh call. A network failure never signs the user out.
- **Countdown from a deadline.** The countdown computes `now + remainingSeconds` and shows the time left every half second, so a throttled background tab cannot make it drift. Every answer save returns a fresh `remainingSeconds`, which re-syncs it. At 00:00 it submits exactly once.
- **Answer saving.** A click marks the option at once and saves in the background. A per-question counter ensures an old failed request cannot undo a newer choice. Submit is disabled while any save is in flight, so the last answer cannot be lost.
- **Refresh restores everything.** The exam page loads from `GET /sessions/:id`. If the session is already closed, it goes straight to the result.
- **Admin question form.** Options are labelled A to D with a radio for the correct one, and the form sends a 0-based `correctIndex`. The rule lives in one pure function used by both add and edit, because an off-by-one would silently mis-grade every exam. It gets a frontend test **[TODO: add Vitest and the test]**.
- **Locked exams.** When `isLocked` is true the admin page disables edit and delete controls. This is only a hint: the server's 409 is the real rule.
- **Token storage.** See section 12.

### 4.3 Development proxy and production rewrite

The frontend always calls `/api/...`. In development, the Vite dev server (`vite.config.ts`) forwards `/api` to `http://localhost:3000` and strips the prefix. In production, `frontend/vercel.json` rewrites `/api/*` to the Render backend and sends every other path to `index.html`, so a page reload on a deep link such as `/sessions/<id>` still works. The browser only ever talks to one origin, so the backend needs no CORS configuration.

---

## 5. Prerequisites

- Node.js 20 or newer **[VERIFY version]** and npm
- A PostgreSQL database. This project uses [Neon](https://neon.tech) with two branches: `main` for development and a separate `test` branch for automated tests.

---

## 6. Install and run locally

### 6.1 Clone and install

```bash
git clone https://github.com/chika-mark-dev/IBOSS-PROJECT.git iboss-cbt
cd iboss-cbt

cd backend
npm install
cd ../frontend
npm install
```

`backend/.npmrc` sets `legacy-peer-deps=true` on purpose: `typeorm-naming-strategies` declares peer support only for TypeORM 0.x, while this project uses TypeORM 1.x. It works, and the flag lets a clean clone install without extra arguments.

### 6.2 Configure the backend

Create `backend/.env` (it is git-ignored, and must never be committed):

```env
PORT=3000
DATABASE_URL=postgresql://<user>:<password>@<host>/<db>?sslmode=require
DB_SYNC=true
JWT_ACCESS_SECRET=long random string
JWT_REFRESH_SECRET=another long random string
```

Generate secrets with: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

`DB_SYNC=true` makes TypeORM create the tables on startup. This is an MVP trade-off: there are no migrations (see Known limitations).

### 6.3 Run the backend

```bash
cd backend
npm run start:dev
```

### 6.4 Run the frontend

```bash
cd frontend
npm run dev
```

The app runs at `http://localhost:5173`. The frontend needs no `.env` file: the dev proxy forwards `/api` to `http://localhost:3000` (change `target` in `vite.config.ts` if your backend uses another port). Start the backend first.

To check the production build: `npm run build` in `frontend/` must finish with no TypeScript errors.

### 6.5 Create an admin

Registration always creates a **student**. To make an admin, register normally, then promote the account in the Neon SQL editor (on the branch your app uses):

```sql
UPDATE "user" SET role = 'ADMIN' WHERE email = 'you@example.com';
```

The table is called `user` (singular, so it needs quotes), and the role values are `ADMIN` and `STUDENT`. Log in again afterwards. The role is stored in the access token, so an old token keeps the old role.

### 6.6 Optional: seed sample questions

Two scripts in `backend/scripts/` post questions through the real API, so the validation and the exam rules apply **[VERIFY file names]**:

- `seed-questions.mjs`: 10 sample questions
- `seed-history.mjs`: 20 world history questions

Create an exam as admin, then:

```bash
cd backend
API_URL="http://localhost:3000" TOKEN="<admin access token>" EXAM_ID="<exam id>" node scripts/seed-history.mjs
```

`API_URL` defaults to the deployed backend, so set it for a local run. Access tokens last 15 minutes. Do this before any student starts the exam, because the first session locks it, and run each script once per exam or the questions double. You can also add questions in the admin UI on the exam's Manage page.

---

## 7. Run the tests

```bash
# Backend (unit tests, no database needed)
cd backend
npm install
npm test

# Frontend
cd ../frontend
npm install
npm test
```

**What the backend tests cover**

| Scenario from the brief                                                  | Where it is tested                                                 |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Correct answers stripped from the student payload                        | `questions/questions.service.spec.ts`                              |
| Server-side grading                                                      | `grading/grading.service.spec.ts`                                  |
| Late submit after the timer (stored as `EXPIRED`)                        | `timer/timer.service.spec.ts`, `sessions/sessions.service.spec.ts` |
| Invalid input (missing session, closed session, question not in session) | `sessions/sessions.service.spec.ts`                                |

The server clock is injected (`CommonService`) and replaced by a `FakeClock` in tests, so timer tests are deterministic.

**Frontend:** `buildQuestionInput` is tested (option C sends `correctIndex` 2; blank options and a missing answer are rejected).

**Known limitations**

- There are no database end-to-end tests. Services are tested with a faked database layer, so SQL and transaction behaviour is verified manually against the live app.
- `typeorm` and `@nestjs/typeorm` are mocked inside the session and question specs. TypeORM 1.x is ESM-only and Jest runs CommonJS here.

### What is covered

| Required test                                | File                                                           | What it proves                                                                                                                       |
| -------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 1. Answers stripped from the student payload | `test/student-payload.e2e-spec.ts` **[TODO: until it passes]** | No correctness data in the exam list, start, reload or save responses. A control check shows `correctIndex` does appear in a result. |
| 2. Accurate grading                          | `src/grading/grading.service.spec.ts`                          | All correct, none correct, unanswered, exact pass mark, one point under, 57 of 100 float case, rounding                              |
| 3. Late submission rejected or flagged       | `src/timer/timer.service.spec.ts` plus **[TODO e2e]**          | On time, edge of the grace window, one second past is classified late, save after expiry is rejected                                 |
| 4. Invalid input                             | `test/invalid-input.e2e-spec.ts` **[TODO: until it passes]**   | Unknown question, `selectedIndex` out of range, wrong type, already-submitted session, bad UUID, another student's session           |

Other tests: the clock and its test double (`src/common`), the shuffle (`src/sessions/shuffle.util.spec.ts`), and `test/authorization.e2e-spec.ts`, which calls every admin route with no token (expects 401) and with a student token (expects 403), and checks that an admin gets through. **[TODO: add the two admin results routes to that test]** The shared setup for the new end-to-end tests (building the app, creating an admin and a student, creating a released exam) lives in `test/helpers.ts`.

**Frontend test [TODO]:** the admin question form sends a 0-based `correctIndex` (option C sends 2). Tested directly against `buildQuestionInput`.

---

## 8. API summary

| Method and path                                                       | Who     | Purpose                                                                                                                                             |
| --------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout` | public  | account and tokens (login and refresh return `access_token`, `refresh_token`, `token_type`, `expires_in`)                                           |
| `GET /users/me`                                                       | any     | the logged-in user's `id`, `name`, `email`, `role`                                                                                                  |
| `GET /exams`                                                          | student | released exams only                                                                                                                                 |
| `POST /exams/:id/sessions`                                            | student | start, or resume the existing attempt (404 if unreleased)                                                                                           |
| `GET /sessions`                                                       | student | the student's own sessions (`sessionId`, `examId`, `status`), used for Start, Resume or View result **[VERIFY built and deployed]**                 |
| `GET /sessions/:id`                                                   | student | reload: questions in order, saved answers, time left                                                                                                |
| `PUT /sessions/:id/answers/:questionId`                               | student | save or change an answer                                                                                                                            |
| `POST /sessions/:id/submit`                                           | student | submit (repeat submit returns the same result)                                                                                                      |
| `GET /sessions/:id/result`                                            | student | score and breakdown, after submit or expiry                                                                                                         |
| `POST /exams`, `GET /exams/admin`, `GET /exams/:id/admin`             | admin   | create, list all, details                                                                                                                           |
| `PATCH /exams/:id`, `PATCH /exams/:id/release`, `DELETE /exams/:id`   | admin   | edit (409 once locked), release, delete                                                                                                             |
| `POST /exams/:examId/questions`, `GET /exams/:examId/questions`       | admin   | add, list with correct answers                                                                                                                      |
| `PATCH /questions/:id`, `DELETE /questions/:id`                       | admin   | edit, delete (409 once the exam is locked)                                                                                                          |
| `GET /exams/:examId/results`                                          | admin   | every student's session for the exam, with name, email and score (score is null while in progress) **[VERIFY tested]**                              |
| `GET /exams/:examId/results/:sessionId`                               | admin   | one student's full result with question text and options (404 if the session belongs to another exam, 409 if still in progress) **[VERIFY tested]** |

Someone else's session returns **404**, not 403, so session ids cannot be probed.

---

## 9. Usage walk-through

1. Register an account, promote it to admin (6.5), and log in. You land on the admin dashboard.
2. Click **Create exam**, fill in the title, duration and pass mark, then add questions on the exam's **Manage** page. Choose the correct option with the radio. (Or seed questions with a script, 6.6.)
3. Back on the dashboard, click **Release** on the exam.
4. Register a second account (a student) and log in. The released exam is on the dashboard.
5. Click **Start exam**. The countdown begins.
6. Answer some questions. Reload the page: the answers, the navigator state and the remaining time are restored.
7. Submit, or wait for 00:00. The result page shows the score, percentage, pass or fail, and the breakdown.
8. Back on the dashboard, the exam now shows **View result**.
9. Use **Log out** in the sidebar.

### Screenshots **[TODO: add after the frontend is final]**

```

```
![alt text](<Screenshot 2026-11-30 152809.png>) ![alt text](<Screenshot 2026-11-30 152355.png>) ![alt text](<Screenshot 2026-11-30 152438.png>) ![alt text](<Screenshot 2026-11-30 152514.png>) ![alt text](<Screenshot 2026-11-30 152558.png>)
![alt text](<Screenshot 2026-11-30 153522.png>) ![alt text](<Screenshot 2026-11-30 153458.png>)
![alt text](<Screenshot 2026-11-30 153608.png>)

---

## 10. Live deployment

| Part     | Host                                                     | Setup                                                                                                                                                                                    |
| -------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend | Vercel, https://iboss-cbt-system.vercel.app              | Root directory `frontend`, framework Vite, build `npm run build`, output `dist`. `frontend/vercel.json` rewrites `/api/*` to the backend and falls back to `index.html`.                 |
| Backend  | Render web service, https://iboss-project-1.onrender.com | Root directory `backend`. Build `npm ci && npm run build`, start `npm run start:prod` **[VERIFY exact commands]**. Environment variables set in the Render dashboard, never in the repo. |
| Database | Neon PostgreSQL                                          | Connection string in `DATABASE_URL` with `sslmode=require`.                                                                                                                              |

Notes:

- Deployed builds run on Linux, which is case-sensitive. Every import must match its filename exactly.
- On Render's free plan the backend sleeps when idle. The first request can take up to a minute, which can make the first login fail. Open the API URL once before using the app.
- The deployed database is separate from a local one, so seed each one separately.
- To redeploy, push to `main`. Both hosts rebuild automatically.

---

## 11. Security decisions

- The answer key is never in any student response before the result. Student question objects are built field by field.
- Admin routes are protected by a role guard at controller level, so routes added later are covered automatically. A test calls every admin route as a student and without a token.
- Students can only read and write their own sessions: every lookup uses session id and user id together.
- All id parameters are validated as UUIDs and return a clean 400 for bad input. Request bodies are validated, and unknown fields are stripped.
- User fields returned to the admin are listed one by one (`id`, `name`, `email`), so the password hash can never leak.
- Secrets live in `.env` (local) and in the Render dashboard (deployed), never in the repo. Only the variable names are documented here.
- The clock is the server's only. Nothing the browser sends can change the deadline.
- The frontend hides admin screens from students, but this is only a convenience. The server rejects the calls with 401 or 403.

---

## 12. Known limitations and trade-offs

- **Token storage in the browser: `localStorage`.** The API returns tokens in the response body, and localStorage keeps the frontend independent of cookie and CORS settings on the backend. The trade-off is that any cross-site scripting flaw could read the tokens. Mitigations: the access token is short-lived (15 minutes) and the refresh token (7 days) is rotated on every use. For production I would move the refresh token to an httpOnly, SameSite cookie. **[VERIFY token lifetimes against the auth config]**
- **`DB_SYNC=true`, no migrations.** Fine for an MVP and a take-home. A production system needs migrations.
- **Lazy expiry, no background job.** A session left open is marked `EXPIRED` when next read, not exactly at 00:00. Deadlines are always checked against the clock, so grading is unaffected. Only the status label is late.
- **A late submit is stored as `EXPIRED`.** There is no separate "submitted late" status in the database.
- **`ABANDONED` is defined in the status enum but never set.** It is a leftover from an earlier design.
- **Admin edits are not row-locked.** An admin edit checks `is_locked` without a row lock, so an edit at the exact moment a session starts can race it. The window is milliseconds.
- **Equal marks only.** Every question counts 1 point.
- **Options are not shuffled**, only the question order. The option letters in the UI support up to four options (A to D).
- **Access token role.** The role is read from the token, so a demoted admin keeps access until the token expires (15 minutes).
- **Students only see released exams.** An unreleased exam does not appear in the list at all. This was a deliberate choice to keep drafts invisible.
- **Release is one-way.** There is no un-release endpoint **[VERIFY]**.
- **Inconsistent table names** (`user` and `exam_session` singular, the others plural), left as TypeORM generated them.
- **Frontend tests.** Only the correctIndex rule is planned to be tested **[TODO]**. The exam screen, the refresh logic and the countdown were verified by hand against a running backend.
- **Cold start.** The free Render backend sleeps when idle (section 10).
- No pagination on list endpoints. Styling is deliberately minimal.

---

## 13. Project documents

- [backend/README.md](backend/README.md) and [frontend/README.md](frontend/README.md): details for each half
- `project_plan.md`: scope, decisions, schedule and real hours
- `AI_USAGE.md`: AI tools used, and a real example of AI error that I caught
