# IBOSS CBT: Backend

The API for the IBOSS computer-based test platform. It owns the clock, the grading and the answer key. The browser only displays.

See the [root README](../README.md) for the whole system and the [frontend README](../frontend/README.md) for the client.

**API (deployed):** https://iboss-project-1.onrender.com

> The service runs on a free Render plan and sleeps when idle. The first request after a pause can take up to a minute.

Markers used while drafting: **[VERIFY]** means check against the code, **[TODO]** means not done yet. Remove all of them before submitting.

---

## 1. Stack

- NestJS with TypeScript
- PostgreSQL on Neon, through TypeORM (1.x) with `typeorm-naming-strategies`
- JWT access and refresh tokens, with refresh-token rotation
- Jest for unit and end-to-end tests

---

## 2. Prerequisites

- Node.js 20 or newer and npm **[VERIFY version]**
- A PostgreSQL database. This project uses [Neon](https://neon.tech) with two branches: `main` for development and a separate `test` branch for the end-to-end tests.

---

## 3. Install and run

```bash
cd backend
npm install
```

`.npmrc` sets `legacy-peer-deps=true` on purpose: `typeorm-naming-strategies` declares peer support only for TypeORM 0.x, while this project uses TypeORM 1.x. It works, and the flag lets a clean clone install without extra arguments. Commit this file.

### Environment

Create `backend/.env`. It is git-ignored and must never be committed.

```env
PORT=3000
DATABASE_URL=postgresql://<user>:<password>@<host>/<db>?sslmode=require   # Neon "main" branch
DB_SYNC=true
JWT_ACCESS_SECRET=<long random string>      # [VERIFY variable names]
JWT_REFRESH_SECRET=<another long random string>
```

Generate a secret with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

`DB_SYNC=true` makes TypeORM create the tables on startup. This is an MVP trade-off (see section 12).

### Scripts

| Command              | What it does                                                      |
| -------------------- | ----------------------------------------------------------------- |
| `npm run start:dev`  | Run with file watching                                            |
| `npm run build`      | Compile to `dist/`                                                |
| `npm run start:prod` | Run the compiled app (`node dist/main`)                           |
| `npm test`           | Unit tests, no database needed                                    |
| `npm run test:e2e`   | End-to-end tests, need the test database **[VERIFY script name]** |

The API runs at `http://localhost:3000`. Check it with `GET /health`.

### Create an admin

Registration always creates a **student**. To make an admin, register normally, then promote the account in the Neon SQL editor, on the branch your app uses:

```sql
UPDATE "user" SET role = 'ADMIN' WHERE email = 'you@example.com';
```

The table is called `user` (singular), and the role values are `ADMIN` and `STUDENT`. Log in again afterwards, because the role is stored inside the access token.

### Seed questions

Two scripts post questions through the real API, so the validation and the exam rules apply:

- `scripts/seed-questions.mjs`: 10 sample questions
- `scripts/seed-history.mjs`: 20 world history questions **[VERIFY file names]**

```bash
TOKEN="<admin access token>" EXAM_ID="<exam id>" node scripts/seed-history.mjs
API_URL="http://localhost:3000" TOKEN="..." EXAM_ID="..." node scripts/seed-history.mjs   # local backend
```

`API_URL` defaults to the deployed backend, so set it for a local run. Access tokens last 15 minutes. Seed before any student starts the exam, because the first session locks it. Run each script once per exam, or the questions double.

---

## 4. Architecture

```
src/
  common/     CommonService (the one clock), error filter, health check
  users/      users, GET /users/me
  auth/       login, tokens, JwtAuthGuard, RolesGuard, @Roles, @CurrentUser
  exams/      exams (admin and student views)
  questions/  questions (admin only) and the student-safe projection
  sessions/   sessions, answers, submit, results (student and admin)
  timer/      TimerService: expiry, grace window, remaining time
  grading/    GradingService: pure scoring
  tokens/     issuing tokens, token rotation
```

**Dependencies run one way, with no cycles:**
`sessions → timer, grading, exams, questions, users`, `questions → exams`, `timer → common`.

**Rules about where logic lives:**

- Controllers hold no business rules. They validate input, apply guards and call a service.
- **One clock.** Every time check reads `CommonService.now()`. Tests swap in a fake clock, which is what makes the timer testable.
- **Time rules** live only in `TimerService` (`computeExpiry`, `isExpired`, `remainingSeconds`, `classifySubmit`, with a 10 second grace window).
- **Scoring** lives only in `GradingService`, a pure function with no database. Student results, the admin list and the admin detail all grade through one private helper in `SessionsService`, so they always show the same numbers.
- The student's question payload is built field by field (`id`, `text`, `options`) with no object spread, so a new column can never leak the answer key by accident.

---

## 5. Data model

Six tables. The names are not consistent (`exam_session` and `user` are singular, the rest plural), because TypeORM derived them from the entity names.

| Table            | Purpose                                                                                              |
| ---------------- | ---------------------------------------------------------------------------------------------------- |
| `user`           | accounts, with `role` (`ADMIN` or `STUDENT`)                                                         |
| `exams`          | title, duration, pass mark, `is_released`, `is_locked`                                               |
| `questions`      | text, options, `correctIndex`, `position`, belongs to an exam                                        |
| `exam_session`   | one attempt: status, `started_at`, `expires_at`, `submitted_at`, `question_order`, `total_questions` |
| `answers`        | one saved answer per question per session                                                            |
| `refresh_tokens` | issued refresh tokens, for rotation and logout                                                       |

Key constraints:

- `exams.is_released` controls student visibility. New exams are drafts.
- `exams.is_locked` becomes true when the first session starts, and freezes the exam and its questions.
- `exam_session` has `UNIQUE(user_id, exam_id)`: one attempt per student per exam.
- `question_order` is shuffled once, at session start, so every student gets their own order and a reload keeps it.
- `answers` has `UNIQUE(session_id, question_id)`: saving again overwrites.

Session status (`exam_session_status_enum`): `IN_PROGRESS`, `SUBMITTED`, `EXPIRED`, `ABANDONED`. `ABANDONED` is defined but never set.

---

## 6. How the required behaviours work

| Requirement                          | How it is done                                                                                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Answers never reach the student      | Student responses use field-by-field DTOs. `correctIndex` appears only in a result, after the session is closed.                                  |
| Server-side timer                    | `expires_at` is set once at start and never changes. Every check compares against the server clock.                                               |
| Survives refresh and connection loss | Everything is in PostgreSQL. `GET /sessions/:id` rebuilds the screen. Starting again returns the existing session with its original `expires_at`. |
| Grading                              | `GradingService.grade(questions, selectedAnswers, passMarkPercent)`, run on the server when a session is submitted or its result is read.         |

### Time rules

- A save after `expires_at` is rejected with **409**.
- A submit within **10 seconds** after `expires_at` (the grace window) is stored as `SUBMITTED`.
- A later submit is accepted, stored as `EXPIRED`, and graded on whatever was saved.
- A session never submitted is closed as `EXPIRED` the next time anyone reads it (lazy expiry, no background job).

### Grading rules (deliberate simplifications)

- Every question is worth 1 point. An unanswered question counts as wrong.
- Percentage is `score / total * 100`, rounded to 2 decimals for display only.
- Pass is decided with whole numbers: `score * 100 >= passMarkPercent * totalQuestions`. No floating-point comparison, so an exact pass mark always passes.

### Transactions and concurrency

- **Start** (check the questions, lock the exam, create the session) is one transaction, so an exam is never locked without a session or the reverse. Two simultaneous starts hit the unique constraint, and the loser returns the winner's session.
- **Save answer** and **submit** take a row lock (`pessimistic_write`) on the session, so a late answer cannot slip in while grading, and a repeated submit returns the same result.
- Saving uses an upsert, so repeating a save is safe.

---

## 7. API

### Auth

| Method and path       | Who    | Notes                                                               |
| --------------------- | ------ | ------------------------------------------------------------------- |
| `POST /auth/register` | public | body `name`, `email`, `password`. Always creates a student.         |
| `POST /auth/login`    | public | returns `access_token`, `refresh_token`, `token_type`, `expires_in` |
| `POST /auth/refresh`  | public | rotates the refresh token. The old one stops working.               |
| `POST /auth/logout`   | public | revokes the refresh token                                           |
| `GET /users/me`       | any    | `id`, `name`, `email`, `role` **[VERIFY]**                          |

Tokens: the access token lives 15 minutes (`expires_in: 900`) and carries `sub`, `role`, `iat` and `exp`. The refresh token lives 7 days and carries a `jti`. **[VERIFY lifetimes]** Validation: the email must be valid and the password must contain a number.

### Student

| Method and path                         | Notes                                                                                      |
| --------------------------------------- | ------------------------------------------------------------------------------------------ |
| `GET /exams`                            | released exams only                                                                        |
| `POST /exams/:id/sessions`              | start, or resume the existing attempt. 404 if unreleased, 400 if the exam has no questions |
| `GET /sessions`                         | the student's own sessions (`sessionId`, `examId`, `status`) **[VERIFY built]**            |
| `GET /sessions/:id`                     | reload: questions in order, saved answers, time left                                       |
| `PUT /sessions/:id/answers/:questionId` | body `{ "selectedIndex": number }` (0-based)                                               |
| `POST /sessions/:id/submit`             | submit. A repeat submit returns the same result.                                           |
| `GET /sessions/:id/result`              | score and breakdown. 409 while the session is in progress.                                 |

Someone else's session returns **404**, not 403, so session ids cannot be probed.

### Admin

| Method and path                                                 | Notes                                                                                                                                               |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /exams`, `GET /exams/admin`, `GET /exams/:id/admin`       | create, list all, details                                                                                                                           |
| `PATCH /exams/:id`, `DELETE /exams/:id`                         | edit, delete. Edits return 409 once the exam is locked.                                                                                             |
| `PATCH /exams/:id/release`                                      | make visible to students. No body, no undo.                                                                                                         |
| `POST /exams/:examId/questions`, `GET /exams/:examId/questions` | add, list with correct answers. Body: `text`, `options`, `correctIndex`, `position`.                                                                |
| `PATCH /questions/:id`, `DELETE /questions/:id`                 | edit, delete (409 once the exam is locked)                                                                                                          |
| `GET /exams/:examId/results`                                    | every student's session for the exam, with name, email and score. The score is `null` while a session is in progress. **[VERIFY tested]**           |
| `GET /exams/:examId/results/:sessionId`                         | one student's full result with question text and options. 404 if the session belongs to another exam, 409 if still in progress. **[VERIFY tested]** |

The admin results routes list user fields one by one (`id`, `name`, `email`), so the password hash cannot leak. They fetch users, questions and answers in a fixed number of queries, not one per student.

### Status codes

| Code | When                                                                                        |
| ---- | ------------------------------------------------------------------------------------------- |
| 400  | bad body (validation), bad UUID, `selectedIndex` outside the options, exam has no questions |
| 401  | no token, or an invalid or expired one                                                      |
| 403  | valid token, wrong role                                                                     |
| 404  | not found, someone else's session, unknown question, unreleased exam                        |
| 409  | time is up, session already closed, result requested before submit, edit of a locked exam   |

---

## 8. Security decisions

- The answer key is never in a student response before the result.
- Admin routes are protected by a role guard at controller level, so routes added later are covered automatically.
- Students can only read and write their own sessions: every lookup uses the session id and the user id together.
- All id parameters are validated as UUIDs. Request bodies are validated, and unknown fields are stripped.
- Passwords are stored hashed **[VERIFY: algorithm]**. Responses list user fields explicitly and never return the user entity.
- Refresh tokens are rotated on every use and revoked on logout.
- Secrets live in `.env` (local) and in the Render dashboard (deployed), never in the repo.
- The clock is the server's only. Nothing the browser sends can change a deadline.

---

## 9. Tests

```bash
npm test            # unit tests, no database needed
npm run test:e2e    # end-to-end tests, need the test database  [VERIFY script name]
```

**End-to-end tests run against the separate Neon `test` branch.** Point `DATABASE_URL` at it for the test run, for example through `.env.test` **[VERIFY how the project does this]**. They create users and exams, so never run them against your development data.

| Required test                                | File                                                         | What it proves                                                                                                                       |
| -------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| 1. Answers stripped from the student payload | `test/student-payload.e2e-spec.ts` **[TODO: until passing]** | No correctness data in the exam list, start, reload or save responses. A control check shows `correctIndex` does appear in a result. |
| 2. Accurate grading                          | `src/grading/grading.service.spec.ts`                        | All correct, none correct, unanswered, exact pass mark, one point under, the 57 of 100 float case, rounding                          |
| 3. Late submission rejected or flagged       | `src/timer/timer.service.spec.ts` plus **[TODO e2e]**        | On time, edge of the grace window, one second past is classified late, save after expiry is rejected                                 |
| 4. Invalid input                             | `test/invalid-input.e2e-spec.ts` **[TODO: until passing]**   | Unknown question, `selectedIndex` out of range, wrong type, already-submitted session, bad UUID, another student's session           |

Other tests: the clock and its test double (`src/common`), the shuffle (`src/sessions/shuffle.util.spec.ts`), and `test/authorization.e2e-spec.ts`, which calls every admin route with no token (expects 401) and with a student token (expects 403), and checks that an admin gets through. **[TODO: add the two admin results routes]** The shared setup (building the app, creating an admin and a student, creating a released exam) lives in `test/helpers.ts`.

---

## 10. Deployment

Hosted on Render as a web service, with Neon as the database.

| Setting        | Value                                                     |
| -------------- | --------------------------------------------------------- |
| Root directory | `backend`                                                 |
| Build command  | `npm ci && npm run build` **[VERIFY exact command]**      |
| Start command  | `npm run start:prod` **[VERIFY]**                         |
| Environment    | the variables from section 3, set in the Render dashboard |

- `main.ts` must listen on `process.env.PORT` and on all interfaces **[VERIFY]**.
- The Neon connection string needs `sslmode=require`.
- The deployed database is separate from your local one. Seed it separately.
- Pushing to `main` redeploys automatically.
- The free plan sleeps when idle. The frontend's Vercel rewrite forwards `/api` to this service.

---

## 11. Design decisions worth knowing

- **Lazy expiry instead of a background job.** A scheduler would add a moving part for a label change. Deadlines are always checked against the clock, so grading is unaffected.
- **Grading as a pure function.** It takes data in and returns a result, so it is unit-tested with no database, and every route that shows a score uses it.
- **Resume instead of "already started" errors.** Starting an exam twice returns the existing session, so a refresh, a dropped connection or a second tab all recover safely.
- **404 for someone else's session**, so session ids cannot be probed.
- **One attempt per student per exam**, enforced by a database constraint, not only by code.

---

## 12. Known limitations

- **`DB_SYNC=true`, no migrations.** Fine for an MVP and a take-home. A production system needs migrations.
- **Lazy expiry.** A session left open is marked `EXPIRED` when next read, not exactly at 00:00. Only the status label is late.
- **A late submit is stored as `EXPIRED`.** There is no separate "submitted late" status. The classification is made by `TimerService`, and the service maps it to `EXPIRED`.
- **`ABANDONED` is defined in the status enum but never set.** It is a leftover from an earlier design.
- **Admin edits are not row-locked.** An edit checks `is_locked` without a row lock, so an edit at the exact moment a session starts can race it. The window is milliseconds.
- **Equal marks only.** Every question counts 1 point.
- **Options are not shuffled**, only the question order.
- **Mixed table names** (`exam_session` and `user` singular, the others plural).
- **Release is one-way.** There is no un-release endpoint **[VERIFY]**.
- **Role in the token.** A demoted admin keeps access until the access token expires (15 minutes).
- No pagination on list endpoints.

---

## 13. Troubleshooting

| Symptom                                                                | Likely cause                                                                                                  |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Nest fails at startup: "can't resolve dependencies of SessionsService" | `UsersModule` does not export `UsersService`, or `SessionsModule` does not import it                          |
| A route returns 404 that should exist                                  | The controller is missing from its module's `controllers` list, or the route path doubles a controller prefix |
| `relation "exam_sessions" does not exist`                              | The table is `exam_session` (singular). Check the real names with `information_schema.tables`.                |
| `npm install` fails with a peer dependency error                       | `.npmrc` with `legacy-peer-deps=true` is missing                                                              |
| Database connection errors on Render                                   | `DATABASE_URL` is missing from the dashboard, or lacks `sslmode=require`                                      |
| First request takes about a minute                                     | The free service was asleep                                                                                   |
