# IBOSS CBT: Computer-Based Test Platform

A web app where an admin creates timed multiple-choice exams and students take them. The server owns the clock, the grading and the answer key. The browser only displays.

**Live app:** https://iboss-cbt-system.vercel.app/login
**API:** https://iboss-project-1.onrender.com

> The backend runs on a free Render plan and sleeps when idle. The first request after a pause can take up to a minute. If the first login fails or hangs, wait and try again.

- **Backend:** NestJS + TypeScript, PostgreSQL (Neon), TypeORM
- **Frontend:** React + Vite + TypeScript, react-router-dom, built-in `fetch`
- **Repo layout:** `backend/` and `frontend/`, each with its own README. This file is the overview and the quick start.

Markers used while drafting: **[VERIFY]** means check against the code, **[TODO]** means not done yet. Remove all of them before submitting.

---

## 1. What it does

**Admin**

- Logs in and lands on an admin dashboard listing every exam with its state (Draft, Released, Locked).
- Creates an exam (title, duration, pass mark), then adds, edits and deletes questions while the exam is not locked.
- Releases the exam to students. Drafts are never visible to students.
- Sees every student's result for an exam (backend routes in section 8; frontend results screen **[TODO]**).

**Student**

- Registers, logs in, and lands on a dashboard listing released exams.
- Starts an exam and gets the questions in a personal shuffled order, with a countdown that comes from the server.
- Saves answers as they go, and can change them until time is up.
- Refreshing the page or losing the connection loses nothing: the session, the saved answers and the remaining time are restored from the server.
- Is auto-submitted at 00:00, or submits manually after a confirmation that warns about unanswered questions.
- Sees a result: score, percentage, pass or fail, and a per-question breakdown.

Both roles have a profile page showing their name, email and role, with a Log out button under Settings.

---

## 2. How the required behaviours are met

| Requirement                                 | How it is done                                                                                                                                                                                                                                                 |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Correct answers never reach the student     | Students only ever receive `StudentQuestionDto` (`id`, `text`, `options`), built field by field with no object spread. The stored `correctIndex` never appears in a student response until the result, after submit.                                           |
| Server-side timer                           | Every time check reads the server clock through one service (`CommonService.now()`). `expires_at` is set once at session start and never changes. The browser countdown is display only and re-syncs from `remainingSeconds` on load and on every answer save. |
| Survives refresh and connection loss        | The session, its question order and every saved answer live in PostgreSQL. `GET /sessions/:id` rebuilds the full screen state. Starting again returns the existing session with the original `expires_at`.                                                     |
| Auto-submit at 00:00                        | The browser submits when the countdown reaches zero. The server then decides on time or late (see below). Sessions never submitted are closed as `expired` the next time anyone reads them.                                                                    |
| Question navigator (answered vs unanswered) | `answers` in the session response maps each answered question id to the chosen option. The frontend marks a question answered when its id is a key in `answers`, so option A (index 0) counts correctly.                                                       |
| Server-side grading                         | `GradingService` is a pure function. It runs on the server when a session is submitted or its result is read. The browser never computes a score.                                                                                                              |
| Results summary                             | Score, total, percentage, pass or fail, status, and a per-question breakdown.                                                                                                                                                                                  |

### Time rules

- A save after `expires_at` is rejected with 409.
- A submit within **10 seconds** after `expires_at` (the grace window, `GRACE_SECONDS`) is `submitted`.
- A later submit is accepted but stored as `submitted_late`. **[VERIFY: in `SessionsService.submit()` a late submit is currently stored as `expired`; fix the code or change this line]**
- A session never submitted becomes `expired` when next read, and is graded on whatever was saved.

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

**Data model (6 tables):** `users`, `exams`, `questions`, `exam_sessions`, `answers`, `refresh_tokens`.

- `exams.is_released` controls student visibility. New exams are drafts.
- `exams.is_locked` becomes true when the first session starts, and freezes the exam and its questions.
- `exam_sessions` has `UNIQUE(user_id, exam_id)`: one attempt per student per exam. It also stores `question_order` (shuffled once, at start) and `total_questions`.
- `answers` has `UNIQUE(session_id, question_id)`: saving again overwrites.

**Transactions:** session start (check questions, lock exam, create session) is one transaction, so an exam is never locked without a session or the reverse. Save-answer and submit take a row lock on the session, so a late answer cannot slip in while grading, and a repeated submit returns the same result.

---

## 4. Frontend

React + Vite + TypeScript. Routing with `react-router-dom`, network calls with the built-in `fetch`, plain CSS in one shared stylesheet (`src/index.css`). No UI library.

### 4.1 Structure

```
frontend/src
  api/         client.ts (the only file that calls fetch), auth.ts, users.ts,
               exams.ts, sessions.ts, adminExams.ts, adminQuestions.ts, types.ts
  auth/        tokenStore.ts, AuthContext.tsx, RequireAuth.tsx, RequireAdmin.tsx
  admin/       buildQuestionInput.ts (the 0-based correctIndex rule, one pure function)
  components/  Layout.tsx, Countdown.tsx, QuestionNavigator.tsx, QuestionForm.tsx
  pages/       LoginPage, RegisterPage, DashboardPage, ExamListPage,
               ExamSessionPage, ResultPage, ProfilePage,
               AdminDashboardPage, CreateExamPage, AdminExamPage
```

### 4.2 Routes

| Path                   | Page                                                         | Who      |
| ---------------------- | ------------------------------------------------------------ | -------- |
| `/login`, `/register`  | Login, register                                              | public   |
| `/dashboard`           | Students see released exams. Admins see the admin dashboard. | any user |
| `/profile`             | Name, email, role, Settings with Log out                     | any user |
| `/sessions/:id`        | The exam screen (restored from the server on reload)         | student  |
| `/sessions/:id/result` | Result and breakdown                                         | student  |
| `/admin/exams/new`     | Create exam                                                  | admin    |
| `/admin/exams/:id`     | Manage an exam: edit, delete, and its questions              | admin    |

`/exams` and unknown paths redirect to `/dashboard`. The role-based routing in the frontend is a convenience only: the server enforces every rule with 401 and 403.

### 4.3 Key decisions

- **One API client.** `request()` in `api/client.ts` is the only place that calls `fetch`. It adds the `Authorization` header and throws a typed `ApiError` carrying the HTTP status, so screens can tell 409 (time is up), 404 and a network failure (status 0) apart.
- **Expired access token during an exam.** The access token lives 15 minutes and an exam can last longer. On a 401 the client calls `POST /auth/refresh` once, saves the new tokens and repeats the request. The refresh token is rotated on every refresh, so all waiting requests share one in-flight refresh. A network failure never signs the user out. If the refresh itself is rejected, tokens are cleared and the user goes to `/login`. Exam state is on the server, so signing in again and pressing Start resumes the same session.
- **Countdown from a deadline.** `Countdown` computes `deadline = now + remainingSeconds` whenever it receives the server's number, and displays `deadline - now` every half second. A tick counter would drift when a browser throttles a background tab. Every answer save returns a fresh `remainingSeconds`, which re-syncs the countdown. At 00:00 it calls submit exactly once.
- **Answer saving.** Clicking an option marks it immediately and saves in the background. A per-question click counter ensures an old failed request cannot undo a newer choice. A 409 on save means time is up or the session is closed, so the page asks the server for the session state and goes to the result if it is closed.
- **Submit.** The Submit button is disabled while any save is still in flight, so the last answer cannot be lost. A confirm panel shows how many questions are unanswered. A guard prevents a manual submit and the 00:00 auto-submit from both firing. A failed submit shows a Retry button.
- **Refresh restores everything.** The exam page loads from `GET /sessions/:id`. Answers, the navigator and the time left all come from the server. If the session is already closed, the page goes straight to the result.
- **Admin question form.** Options are labelled A to D with a radio for the correct one, and the form sends a 0-based `correctIndex`. The rule lives in one pure function (`admin/buildQuestionInput.ts`) used by both add and edit. An off-by-one here would silently mis-grade every exam, so it gets a frontend test **[TODO: add Vitest and the test]**.
- **Locked exams.** When `isLocked` is true the admin page disables edit and delete controls and explains why. This is only a hint: the server's 409 is the real rule.
- **Token storage.** See section 12.

### 4.4 Development proxy and production rewrite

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
DATABASE_URL=postgresql://<user>:<password>@<host>/<db>?sslmode=require   # Neon "main" branch
DB_SYNC=true
JWT_ACCESS_SECRET=<long random string>        # [VERIFY variable names]
JWT_REFRESH_SECRET=<another long random string>
```

Generate secrets with: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

`DB_SYNC=true` makes TypeORM create the tables on startup. This is an MVP trade-off: there are no migrations (see Known limitations).

### 6.3 Run the backend

```bash
cd backend
npm run start:dev
```

The API runs at `http://localhost:3000`. Check it with `GET /health`.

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
UPDATE users SET role = 'ADMIN' WHERE email = 'you@example.com';
```

The role value is uppercase **[VERIFY: matches the `Role` enum]**. Log in again afterwards. The role is stored in the access token, so an old token keeps the old role.

### 6.6 Optional: seed sample questions

`backend/scripts/seed-questions.mjs` posts 10 sample questions to an exam. Create an exam as admin, then:

```bash
cd backend
TOKEN="<admin access token>" EXAM_ID="<exam id>" node scripts/seed-questions.mjs
```

Do this before any student starts the exam, because the first session locks it. You can also add questions in the admin UI on the exam's Manage page.

---

## 7. Run the tests

```bash
cd backend
npm test            # unit tests, no database needed
npm run test:e2e    # end-to-end tests, need the test database  [VERIFY script name]
```

**End-to-end tests run against the separate Neon `test` branch.** Point `DATABASE_URL` at the test branch for the test run, for example through `backend/.env.test` **[VERIFY how the project does this]**. Never run them against your development data.

### What is covered

| Required test                                | File                                                  | What it proves                                                                                          |
| -------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 1. Answers stripped from the student payload | **[TODO]**                                            | No `correctIndex` anywhere in the start and reload responses                                            |
| 2. Accurate grading                          | `src/grading/grading.service.spec.ts`                 | All correct, none correct, unanswered, exact pass mark, one point under, 57 of 100 float case, rounding |
| 3. Late submission rejected or flagged       | `src/timer/timer.service.spec.ts` plus **[TODO e2e]** | On time, edge of the grace window, one second past is `submitted_late`, save after expiry is rejected   |
| 4. Invalid input                             | **[TODO]**                                            | Unknown question, out-of-range `selectedIndex`, already-submitted session, bad UUID                     |

Other tests: the clock and its test double (`src/common`), the shuffle (`src/sessions/shuffle.util.spec.ts`), and `test/authorization.e2e-spec.ts`, which calls every admin route with no token (expects 401) and with a student token (expects 403), and checks that an admin gets through. **[TODO: add the two admin results routes to that test]**

**Frontend test [TODO]:** the admin question form sends a 0-based `correctIndex` (option C sends 2). Tested directly against `buildQuestionInput`.

---

## 8. API summary

| Method and path                                                       | Who     | Purpose                                                                                                                                             |
| --------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout` | public  | account and tokens (login and refresh return `access_token`, `refresh_token`, `token_type`, `expires_in`)                                           |
| `GET /users/me`                                                       | any     | the logged-in user's `id`, `name`, `email`, `role` **[VERIFY built and tested]**                                                                    |
| `GET /exams`                                                          | student | released exams only                                                                                                                                 |
| `POST /exams/:id/sessions`                                            | student | start, or resume the existing attempt (404 if unreleased)                                                                                           |
| `GET /sessions/:id`                                                   | student | reload: questions in order, saved answers, time left                                                                                                |
| `PUT /sessions/:id/answers/:questionId`                               | student | save or change an answer                                                                                                                            |
| `POST /sessions/:id/submit`                                           | student | submit (repeat submit returns the same result)                                                                                                      |
| `GET /sessions/:id/result`                                            | student | score and breakdown, after submit or expiry                                                                                                         |
| `POST /exams`, `GET /exams/admin`, `GET /exams/:id/admin`             | admin   | create, list all, details                                                                                                                           |
| `PATCH /exams/:id`, `PATCH /exams/:id/release`, `DELETE /exams/:id`   | admin   | edit, release, delete (draft only)                                                                                                                  |
| `POST /exams/:examId/questions`, `GET /exams/:examId/questions`       | admin   | add, list with correct answers                                                                                                                      |
| `PATCH /questions/:id`, `DELETE /questions/:id`                       | admin   | edit, delete (409 once the exam is locked)                                                                                                          |
| `GET /exams/:examId/results`                                          | admin   | every student's session for the exam, with name, email and score (score is null while in progress) **[VERIFY tested]**                              |
| `GET /exams/:examId/results/:sessionId`                               | admin   | one student's full result with question text and options (404 if the session belongs to another exam, 409 if still in progress) **[VERIFY tested]** |

Someone else's session returns **404**, not 403, so session ids cannot be probed.

---

## 9. Usage walk-through

1. Register an account, promote it to admin (6.5), and log in. You land on the admin dashboard.
2. Click **Create exam**, fill in the title, duration and pass mark, then add questions on the exam's **Manage** page. Choose the correct option with the radio.
3. Back on the dashboard, click **Release** on the exam.
4. Register a second account (a student) and log in. The released exam is on the dashboard.
5. Click **Start exam**. The countdown begins.
6. Answer some questions. Reload the page: the answers, the navigator state and the remaining time are restored.
7. Submit, or wait for 00:00. The result page shows the score, percentage, pass or fail, and the breakdown.
8. Open **Profile** and use **Log out** under Settings.

### Screenshots **[TODO: add after the frontend is final]**

```
docs/screenshots/admin-dashboard.png
docs/screenshots/admin-manage-exam.png
docs/screenshots/student-exam-navigator.png
docs/screenshots/result-summary.png
```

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

- **Token storage in the browser: `localStorage`.** The API returns tokens in the response body, and localStorage keeps the frontend independent of cookie and CORS settings on the backend. The trade-off is that any cross-site scripting flaw could read the tokens. Mitigations: the access token is short-lived (15 minutes) and the refresh token (7 days) is rotated on every use. For production I would move the refresh token to an httpOnly, SameSite cookie. This was decided on the frontend build day. **[VERIFY token lifetimes against the auth config]**
- **`DB_SYNC=true`, no migrations.** Fine for an MVP and a take-home. A production system needs migrations.
- **Lazy expiry, no background job.** A session left open is marked `expired` when next read, not exactly at 00:00. Deadlines are always checked against the clock, so grading is unaffected. Only the status label is late.
- **Admin edits are not row-locked.** An admin edit checks `is_locked` without a row lock, so an edit at the exact moment a session starts can race it. The window is milliseconds.
- **Equal marks only.** Every question counts 1 point.
- **Options are not shuffled**, only the question order. The option letters in the UI support up to four options (A to D).
- **Access token role.** The role is read from the token, so a demoted admin keeps access until the token expires (15 minutes).
- **Students only see released exams.** An unreleased exam does not appear in the list at all. This was a deliberate choice to keep drafts invisible.
- **Release is one-way.** There is no un-release endpoint **[VERIFY]**.
- **Frontend tests.** Only the correctIndex rule is planned to be tested **[TODO]**. The exam screen, the refresh logic and the countdown were verified by hand against a running backend.
- **Cold start.** The free Render backend sleeps when idle (section 10).
- No pagination on list endpoints. Styling is deliberately minimal.

---

## 13. Project documents

- `project_plan.md`: scope, decisions, schedule and real hours
- `AI_USAGE.md`: AI tools used, and a real example of AI error that I caught
