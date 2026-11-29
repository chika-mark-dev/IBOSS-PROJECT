# Project Plan: Robust CBT (Computer-Based Testing) Solution

> This plan was written before the build and updated after it. Where the finished system differs from the original plan, the text says so, and section 11 lists every deviation with its reason. Section 12 records the time actually spent.

## 1. Goal and guiding principle

Admins create timed multiple-choice exams. Students take them in the browser. The server grades.

The design follows one principle: **never trust the client.** That gives four rules the whole system is built around:

1. **Answers never leave the server during an exam.** Student-facing responses do not contain correct answers.
2. **The server owns the clock.** The browser countdown is a display only; the server decides what is on time.
3. **The server grades.** The client sends chosen options, never a score.
4. **State lives on the server.** A refresh or a dropped connection loses nothing.

## 2. Tech stack and why

| Layer     | Choice                                   | Why (driven by project needs)                                                                                                                                                                                                                        |
| --------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend   | NestJS + TypeScript                      | Declarative input validation (DTOs and pipes), one central place for safe error responses (exception filter), dependency injection so the timer can be tested with a fake clock, modules that enforce separation of concerns, guards for role checks |
| Database  | PostgreSQL (Neon)                        | Relational data with foreign keys; transactions and row locking so concurrent submits cannot both succeed                                                                                                                                            |
| ORM       | TypeORM                                  | First-class transactions and pessimistic row locks, which the submit path needs                                                                                                                                                                      |
| Frontend  | React + TypeScript (Vite)                | Required by the brief; TypeScript keeps request and response shapes aligned with the backend. `react-router-dom` for routing and the built-in `fetch`, with no UI library and no state library, because the app has few screens and little shared state |
| Auth      | JWT access and refresh tokens + role guard | Admin and student separation, per-session ownership checks, and short-lived access tokens with rotating refresh tokens                                                                                                                             |
| Tests     | Jest (unit + integration with Supertest) | Standard for NestJS                                                                                                                                                                                                                                  |
| Hosting   | Vercel (frontend), Render (backend), Neon (database) | Free tiers, deploy on push to `main`. A Vercel rewrite forwards `/api` to the backend, so the browser sees one origin and no CORS setup is needed                                                                                    |

## 3. Architecture

```
iboss-cbt/
├── backend/src/
│   ├── auth/       register, login, refresh, logout, JWT, role guard
│   ├── users/      users, GET /users/me
│   ├── exams/      exams (admin CRUD and release, student list)
│   ├── questions/  questions (admin CRUD), student-safe projection
│   ├── sessions/   start, resume, save answer, submit, results, shuffle, admin results
│   ├── timer/      TimerService: expiry, grace window, remaining time
│   ├── grading/    scoring only
│   ├── tokens/     refresh-token issuing and rotation
│   └── common/     CommonService (the one clock), error filter, health check
├── frontend/src/
│   ├── api/        client.ts and one file per area (auth, users, exams, sessions, adminExams, adminQuestions), plus types.ts
│   ├── auth/       tokenStore, AuthContext, RequireAuth, RequireAdmin
│   ├── admin/      buildQuestionInput (the 0-based correctIndex rule)
│   ├── components/ Layout, Countdown, QuestionNavigator, QuestionForm
│   ├── pages/      Login, Register, Dashboard, ExamList, ExamSession, Result, Profile, AdminDashboard, CreateExam, AdminExam
│   └── index.css   the single stylesheet
├── project_plan.md
├── AI_USAGE.md
└── README.md       (each of backend/ and frontend/ also has its own README)
```

Each backend module has the same inner shape: **controller** (receive, validate, call a service, respond), **service** (the rules), **entity** (table), **DTOs** (allowed input and output shapes).

Three boundaries that must hold:

1. `grading/` never touches the database. It takes questions and answers in and returns a score out, so it is a pure unit-testable function.
2. Timer rules live in one place (`timer/`) and read time only from the injected clock (`CommonService.now()`).
3. Controllers contain no business rules.

## 4. Data model

```mermaid
erDiagram
  USER ||--o{ EXAM_SESSION : takes
  USER ||--o{ REFRESH_TOKENS : holds
  EXAMS ||--o{ QUESTIONS : contains
  EXAMS ||--o{ EXAM_SESSION : "attempted in"
  EXAM_SESSION ||--o{ ANSWERS : has
  QUESTIONS ||--o{ ANSWERS : "answered by"
```

| Table            | Key columns                                                                                                      | Notes                                                                                                                                                      |
| ---------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `user`           | id, name, email (unique), password hash, role (`ADMIN` or `STUDENT`)                                             | Passwords are hashed, never stored in plain text                                                                                                           |
| `exams`          | id, title, duration_minutes, pass_mark_percent, is_released, is_locked, created_at                               | New exams are drafts. `is_locked` becomes true when the first session starts                                                                               |
| `questions`      | id, exam_id, text, options (JSON list), correct_index, position                                                  | The only table holding correct answers. Student endpoints never select `correct_index`                                                                     |
| `exam_session`   | id, exam_id, user_id, started_at, expires_at, submitted_at, status, question_order (JSON list), total_questions  | `UNIQUE (user_id, exam_id)`. `expires_at` is computed once at start. Status: `IN_PROGRESS`, `SUBMITTED`, `EXPIRED`, `ABANDONED` (never set)                 |
| `answers`        | id, session_id, question_id, selected_index, answered_at                                                         | `UNIQUE (session_id, question_id)`; changing an answer updates the row                                                                                     |
| `refresh_tokens` | issued refresh tokens                                                                                            | Used for rotation and logout                                                                                                                               |

Design notes:

- **Options as a JSON column**, with the correct answer stored as an index. Options are always read and written together with their question, so a separate table adds a join and code with no benefit for this scope.
- **`expires_at` is stored, not recomputed.** If an admin edits the exam duration later, a running session's deadline does not move. In practice an exam is frozen once locked, so this cannot happen.
- **`question_order` is stored per session** so the shuffled order stays stable across refreshes.
- **No score column.** A result is graded from the saved answers each time it is read, by the same pure function, so a score can never disagree with the answers.
- Table names are not consistent (`user` and `exam_session` singular, the rest plural), because TypeORM derived them from the entity names.

## 5. API

| Who     | Endpoint                                                              | Purpose                                                                                |
| ------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Public  | `POST /auth/register`                                                 | Create a student account (role is never client-chosen)                                 |
| Public  | `POST /auth/login`, `/auth/refresh`, `/auth/logout`                   | Verify credentials and return tokens; rotate the refresh token; revoke it              |
| Any     | `GET /users/me`                                                       | The signed-in user's `id`, `name`, `email`, `role`                                     |
| Admin   | `POST /exams`, `GET /exams/admin`, `GET /exams/:id/admin`             | Create an exam, list all exams, view one                                               |
| Admin   | `PATCH /exams/:id`, `PATCH /exams/:id/release`, `DELETE /exams/:id`   | Edit (409 once locked), release to students, remove                                    |
| Admin   | `POST /exams/:examId/questions`, `GET /exams/:examId/questions`       | Add a question; list an exam's questions with correct answers                          |
| Admin   | `PATCH /questions/:id`, `DELETE /questions/:id`                       | Edit or remove a question (409 once the exam is locked)                                |
| Admin   | `GET /exams/:examId/results`, `GET /exams/:examId/results/:sessionId` | Every student's session for an exam; one student's full result with question text      |
| Student | `GET /exams`                                                          | List released exams (no questions, no answers)                                         |
| Student | `POST /exams/:id/sessions`                                            | Start the exam; a duplicate start returns the existing session                         |
| Student | `GET /sessions`                                                       | The student's own sessions, so the list can show Start, Resume or View result          |
| Student | `GET /sessions/:id`                                                   | Resume: questions in stored order, saved answers, remaining seconds                    |
| Student | `PUT /sessions/:id/answers/:questionId`                               | Save one answer immediately                                                            |
| Student | `POST /sessions/:id/submit`                                           | Submit; the server grades and returns the result                                       |
| Student | `GET /sessions/:id/result`                                            | View the result of a closed session                                                    |

## 6. How the hard parts work

### 6.1 Answers are never leaked

Student and admin views are **separate endpoints with separate response types**. The student question type is built field by field (`id`, `text`, `options`), so there is nothing to leak by accident. A test asserts that the student payload contains no correct answer anywhere.

### 6.2 Timer synchronization

- At session start the server computes `expires_at = now + duration` and stores it.
- Every session response includes **remaining seconds, calculated by the server**. The browser counts down locally for display and **re-syncs from the server** on every load and every answer save.
- All time comparisons use a single injected clock. Tests replace it with a fake clock to simulate expiry.

| Event                                   | Rule                                                                                                                                                              |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Save an answer                          | Allowed only before `expires_at`; afterwards rejected with 409. Every stored answer was therefore made in time                                                    |
| Submit within `expires_at` + 10 s grace | Accepted, status `SUBMITTED`. The grace covers network latency for the browser's auto-submit at 00:00                                                             |
| Submit after the grace                  | Accepted, stored as `EXPIRED` and graded on the saved answers. (The plan called this `submitted_late`; see section 11)                                              |
| Never submitted                         | When the session is next accessed after `expires_at` + grace, the server closes it itself, grades the saved answers, status `EXPIRED`. No background job needed    |

Accepting a late submit (instead of rejecting it) means an honest student with a dropped connection still gets a result, and nobody gains anything by being late, because answers made after expiry were never stored.

### 6.3 Concurrency and double submission

Submit runs inside a **database transaction with a pessimistic row lock** on the session. If an auto-submit and a manual click race, one waits for the other; the second sees the session is already finalized and returns the same result. Grading happens once. Saving an answer takes the same lock, so a late answer cannot slip in while the session is being graded.

Starting an exam is one transaction (check the questions, lock the exam, create the session) and is protected by `UNIQUE (user_id, exam_id)`. If two start requests race, the database lets one insert win and the other request returns the existing session.

Saving an answer to a closed session returns `409 Conflict`.

### 6.4 Grading

Grading is a pure function in `grading/`: it receives the questions (with correct indices) and the stored answers, and returns score, percentage, pass or fail, and a per-question breakdown. It matches by question id, so the shuffled order has no effect. Unanswered questions count as incorrect. Pass is decided with whole numbers (`score * 100 >= passMark * total`), so an exact pass mark always passes and there is no floating-point comparison. The student result, the admin list and the admin detail all grade through one shared helper, so they always show the same numbers.

### 6.5 Question shuffle

Questions are shuffled **once per student, on the server**, at session start, using **Fisher-Yates** (not `sort(() => Math.random() - 0.5)`, which is biased). The resulting list of ids is stored in `question_order` and reused on every resume. Answer options keep the admin's order for every student.

### 6.6 Authentication and authorization

- **Authentication:** register and login, passwords hashed. The access token lives 15 minutes and is sent in the `Authorization` header. The refresh token lives 7 days, is rotated on every use, and is revoked on logout.
- **Authorization:** a role guard protects admin routes; an **ownership check** ensures a student can only read, answer, or submit their own sessions. Someone else's session returns `404` (not `403`) so ids cannot be probed.
- Registration always creates a `STUDENT`. An admin is made by promoting an account with one SQL statement (see the README).

### 6.7 Validation and errors

All input goes through DTO validation (types, ranges, unknown fields rejected), and every id parameter is validated as a UUID. A global exception filter returns consistent, safe messages with no stack traces or internals. Examples: unknown question, option index out of range, malformed body, bad id.

## 7. Frontend structure and how it was built

### 7.1 Principles

1. **The browser only displays.** It never computes a score, a deadline or an answer key. It sends chosen options and renders what the server returns.
2. **Each layer has one job**, so a bug has one place to live (7.2).
3. **The server is the real gate.** Screens hide what a user should not use, but every rule is enforced by the API with 401, 403 or 409.
4. **State comes from the server.** Nothing about an exam attempt lives only in the browser, which is what makes a refresh safe.

### 7.2 Layers

| Layer          | Files                                                  | Responsibility                                                                                                                                  |
| -------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| API client     | `api/client.ts`                                        | The only file that calls `fetch`. Adds the token, throws a typed `ApiError` with the HTTP status, and refreshes an expired token once on a 401. |
| API modules    | `api/auth.ts`, `exams.ts`, `sessions.ts`, `adminExams.ts`, `adminQuestions.ts`, `users.ts` | One function per endpoint, typed with `api/types.ts`. No UI code.                                              |
| Token storage  | `auth/tokenStore.ts`                                   | The only file that touches the stored tokens. Changing where tokens live means editing this one file.                                         |
| Auth state     | `auth/AuthContext.tsx`                                 | Loads the signed-in user once and shares it with every page. Provides `logout`.                                                                 |
| Route guards   | `auth/RequireAuth.tsx`, `auth/RequireAdmin.tsx`       | Redirect a logged-out visitor to login, and a non-admin away from admin pages.                                                                  |
| Pure logic     | `admin/buildQuestionInput.ts`                          | The 0-based `correctIndex` rule and the question checks, as a pure function that is easy to test.                                              |
| Components     | `Layout`, `Countdown`, `QuestionNavigator`, `QuestionForm` | Reusable pieces with no API calls, except `Layout` (logout).                                                                               |
| Pages          | `pages/*`                                              | One page per route. They load data through the API modules and own the loading, error and empty states.                                         |
| Styling        | `index.css`                                            | One stylesheet with shared classes (cards, tiles, chips, badges, buttons), so no page repeats styling.                                          |

### 7.3 Routes

| Path                   | Page                                                         | Who      |
| ---------------------- | ------------------------------------------------------------ | -------- |
| `/login`, `/register`  | Login, register                                              | public   |
| `/dashboard`           | Students see their exams. Admins see the admin dashboard.    | any user |
| `/profile`             | Name, email, role, Log out                                   | any user |
| `/sessions/:id`        | The exam screen                                              | student  |
| `/sessions/:id/result` | Result and breakdown                                         | student  |
| `/admin/exams/new`     | Create an exam                                               | admin    |
| `/admin/exams/:id`     | Manage an exam and its questions                             | admin    |

The exam lives at `/sessions/:id`, not `/exams/:id`, because the session id is what the server needs to restore an attempt: after a refresh the address alone is enough to call `GET /sessions/:id`.

### 7.4 Layout

Every page sits in one `Layout`: a title banner ("IBOSS CBT SYSTEM"), then, for a signed-in user, a left sidebar (Dashboard, Profile, the user's name and role, Log out) and the page content. On a phone the sidebar collapses into a bar across the top. Students and admins share the shell; the dashboard decides which view to show from the user's role.

### 7.5 The mechanisms that carry the requirements

- **Survives refresh.** The exam page loads from `GET /sessions/:id`: questions in order, saved answers, time left. If the session is already closed it goes straight to the result.
- **Countdown from a deadline.** The countdown stores `now + remainingSeconds` and shows the time left every half second. A tick counter would drift when a browser slows a background tab; a deadline stays correct. Each answer save returns a fresh `remainingSeconds`, which re-syncs it. At 00:00 it submits exactly once.
- **Answer saving.** A click marks the option at once and saves in the background. A per-question click counter ensures an old failed request cannot undo a newer choice. A 409 means time is up, so the page asks the server for the session state and goes to the result if it is closed.
- **Submit.** The button is disabled while any save is in flight, so the last answer cannot be lost. A confirmation shows how many questions are unanswered. A guard stops a manual submit and the 00:00 auto-submit from both firing, and a failed submit shows a Retry button.
- **Navigator.** A question is answered when its id is a key in the session's `answers`. The check is `id in answers`, so option A (index 0) counts correctly.
- **Token refresh.** The 15-minute access token can expire during a longer exam. On a 401 the client refreshes once and repeats the request. The refresh token is rotated on every use, so all requests that fail together share one refresh call. A network failure never signs the user out.
- **Admin question form.** Options A to D with a radio for the correct one, and a 0-based `correctIndex`. One shared form serves add and edit, and the rule lives in one tested function, because an off-by-one would silently mis-grade every exam.
- **Locked exams.** The Manage page disables editing once `isLocked` is true and explains why. It is a hint only; the server's 409 is the rule.

### 7.6 How it was built

The frontend was built in small steps, each ending with a check against the real API before the next began:

| Stage | What was built                                                         | Check                                                                    |
| ----- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| 1     | Scaffold, routes, dev proxy to the backend                             | Every route renders a placeholder                                        |
| 2     | Types for every response, token store, the API client with refresh     | Build passes; a bad access token is refreshed, a bad refresh token logs out |
| 3     | Login, register, route guards                                          | Wrong password, duplicate email, protected routes                        |
| 4     | Exam list and Start                                                    | Released exams only; a second Start returns the same session             |
| 5     | Exam screen: load, answers, countdown, navigator, submit, auto-submit  | Reload restores everything; shortened deadline auto-submits once         |
| 6     | Result page                                                            | Score matches the server; unanswered shows "No answer"                   |
| 7     | Shared stylesheet, then the console layout with sidebar and profile    | Same screens, all widths                                                 |
| 8     | Admin dashboard, release, create exam, Manage page with question forms | Correct answer sends the right index; locked exam is read-only           |
| 9     | Student dashboard: Resume and View result                              | Needs `GET /sessions`                                                    |
| 10    | Deployment: Vercel rewrite and page-reload fallback                    | Register, reload and deep links work on the live site                    |

### 7.7 Frontend testing

The pure logic is tested directly (the `correctIndex` rule). The screens were checked by hand against a running backend. Automated frontend tests are listed as a known gap in section 11.

## 8. Task breakdown and scoping

The brief estimates 5 to 7 hours. I scoped a **core MVP that fits about 7 hours**, then listed what I added on top and why.

### Core (about 7 hours)

| Milestone                                                                                    | Est.  |
| -------------------------------------------------------------------------------------------- | ----- |
| Setup: repo, NestJS and React scaffolds, database connection, entities                       | 0.5 h |
| Exams and questions: admin CRUD, student list, separate response shapes                      | 1.0 h |
| Sessions: start, resume, save answer, submit, timer rules, shuffle                           | 1.5 h |
| Grading and results                                                                          | 0.5 h |
| Core tests (the 4 required scenarios)                                                        | 1.0 h |
| React student flow: exam screen, countdown, navigator, refresh recovery, auto-submit, result | 1.5 h |
| React admin screens (minimal)                                                                | 0.5 h |
| Documentation: README(s), this plan, AI_USAGE.md                                             | 0.5 h |

### Added scope, and why

| Addition                                                                                        | Reason                                                                                                                        |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Authentication and authorization (users, JWT, refresh tokens, role guard, ownership check)      | Access control is central to the security criterion, and an open admin API would undermine the "answers not leaked" guarantee |
| Extra tests (ownership, roles, duplicate start, double submit, lazy expiry, shuffle properties) | These prove the concurrency and security claims above                                                                         |
| Admin results API                                                                               | An admin needs to see every student's outcome                                                                                 |
| Dashboard with Resume and View result, sidebar layout, profile and logout                       | A clear start-to-finish flow for both roles                                                                                   |
| Deployment (Vercel, Render, Neon) and seed scripts                                              | A reviewer can use the live app without installing anything                                                                   |
| UI polish                                                                                       | Clear states and a consistent look                                                                                            |

Estimates are planned figures; the real hours are in section 12. If I had to cut scope under time pressure, the order was: UI polish, then extra tests, and never the four required tests or the timer logic.

## 9. Testing

Unit tests need no database. Integration tests start the real app and use a **separate test database** (a separate Neon branch) so real data is never touched.

**Required scenarios**

1. Starting a session: the response contains no correct answers.
2. Grading accuracy (unit): 4 questions, 3 correct gives 3/4, 75%, pass at a 50% pass mark.
3. Timer, using a fake clock: saving after expiry is rejected; submitting inside the grace window is on time; submitting after it is classified late.
4. Invalid input: unknown question, option index out of range, wrong type, malformed id, and an already-submitted session (`409`).

**Extras**

5. Another student's session returns `404`.
6. A student calling an admin endpoint gets `403`; no token gets `401`.
7. A duplicate start returns the same session.
8. A double submit returns the same result and grades once.
9. An abandoned session is closed as `EXPIRED` on next access.
10. Shuffle properties: stored order has exactly the exam's question ids with no duplicates, resume returns the identical order, and score is unaffected by order.

**Status** **[Todo]**

| Scenario | Where                                                    | Status                                  |
| -------- | -------------------------------------------------------- | --------------------------------------- |
| 1        | `test/student-payload.e2e-spec.ts`                       | **[TODO: passing or not]**              |
| 2        | `src/grading/grading.service.spec.ts`                    | done                                    |
| 3        | `src/timer/timer.service.spec.ts`                        | unit done; end-to-end **[TODO]**        |
| 4        | `test/invalid-input.e2e-spec.ts`                         | **[TODO: passing or not]**              |
| 5, 6     | `test/authorization.e2e-spec.ts`                         | done for 6; **[VERIFY]** for 5          |
| 10       | `src/sessions/shuffle.util.spec.ts`                      | done                                    |

## 10. Assumptions and trade-offs

**Assumptions**

- One attempt per student per exam.
- Questions are single-answer multiple choice, with up to four options (A to D).
- Unanswered questions score zero; there is no negative marking.
- An exam's questions cannot be edited or deleted once any session exists for it (409), so stored question orders never go stale. The exam is locked when the first session starts.
- The pass mark is a percentage set per exam.
- Network delay is covered by a 10-second grace window, kept as a named setting.
- Students see released exams only. A draft is invisible to them, which keeps unfinished content private.

**Trade-offs made for this MVP**

| Decision                                        | Trade-off                                                                                                                 |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Single attempt per exam                         | No retakes; production would let an admin reset an attempt                                                                |
| Options stored as JSON on the question          | Cannot query individual options cheaply; fine because options are only ever read with their question                      |
| A late submit is stored as `EXPIRED`            | No separate "late" label; honest network failures are still graded                                                        |
| Lazy expiry instead of a background job         | An abandoned session is only finalized when next accessed, which is simpler and sufficient for an MVP                     |
| Single clock source in application code         | Several app instances could drift slightly; production would use database time or synchronized clocks                     |
| Fixed question order per session, shuffled once | Reduces copying; per-option shuffling was skipped because it would require an option-order mapping in the riskiest code   |
| TypeORM schema auto-sync                        | Fast for an MVP; production would use migrations                                                                          |
| Tokens in `localStorage`                        | Simple and independent of cookie and CORS settings, but a cross-site scripting flaw could read them. Mitigated by a 15-minute access token and a rotating refresh token; production would use an httpOnly cookie for the refresh token |
| No frontend state library                       | Few screens and little shared state, so React state and one auth context are enough                                       |
| A Vercel rewrite to the backend                 | One origin and no CORS to configure, but the frontend host forwards every API call                                        |
| Free tiers (Neon, Render)                       | The first request after idle can be slow (cold start)                                                                     |

## 11. Deviations from the original plan, and known gaps

**What changed during the build, and why**

| Planned                                         | Built                                                                 | Reason                                                                                                              |
| ----------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Status `submitted_late`                         | A late submit is stored as `EXPIRED`                                  | The status enum has four values and none is "late". The grace-window rule is unchanged and tested in the timer unit tests |
| Lowercase statuses and `users`, `exam_sessions` | Uppercase statuses; tables `user` and `exam_session`                  | Names came from the enum and the entities. The frontend uses the backend's values as they are                       |
| A `score` column on the session                 | No stored score; results are graded on read                           | One pure grading function cannot disagree with the saved answers                                                    |
| Admin created by a seed script                  | Promote an account with one SQL statement                             | Simpler and safer than shipping a default admin password                                                            |
| "Edits blocked once any session exists"         | An `is_locked` flag on the exam, set when the first session starts    | Makes the rule explicit, visible to the admin screens, and cheap to check                                           |
| Refresh tokens listed as not implemented        | Implemented, with rotation and logout                                 | A 15-minute access token would otherwise end a long exam                                                            |
| A `hooks/` folder in the frontend               | Logic lives in the pages and components, with the layers in 7.2       | There was too little shared logic to justify hooks                                                                  |
| A plain list of exams for students              | A dashboard with exam cards and Start, Resume and View result buttons | A clearer flow; it needed one extra read-only endpoint (`GET /sessions`)                                            |

**Known gaps and next steps**

- Password reset, email verification, and rate limiting on login are not implemented **[VERIFY]**.
- No admin screen for students' results yet. The API routes exist and are ready to use.
- No admin UI to reset an attempt or allow retakes.
- No pagination on lists.
- No automated frontend tests beyond the planned `correctIndex` test.
- The status enum still contains `ABANDONED`, which nothing sets.
- Option shuffling and per-student question pools are possible extensions.
- Move to database-side time and migrations for a multi-instance deployment.

## 12. Time actually spent

**[10 h]**

| Area                                                            | Planned | Actual |
| --------------------------------------------------------------- | ------- | ------ |
| Setup, entities, database connection                            | 0.5 h   | ? h    |
| Authentication, refresh tokens and authorization                | 1.5 h   | ? h    |
| Exams and questions (backend)                                   | 1.0 h   | ? h    |
| Sessions, timer, shuffle (backend)                              | 1.5 h   | ? h    |
| Grading and results (backend)                                   | 0.5 h   | ? h    |
| Admin results API                                               | n/a     | ? h    |
| Backend tests (required scenarios and extras)                   | 2.0 h   | ? h    |
| Frontend: setup, API client, auth screens, guards               | 0.5 h   | ? h    |
| Frontend: student flow (exam screen, countdown, navigator, result) | 1.5 h | ? h    |
| Frontend: admin screens (dashboard, create, Manage)             | 0.5 h   | ? h    |
| Frontend: dashboard, sidebar layout, styling                    | 0.5 h   | ? h    |
| Deployment (Vercel, Render, Neon) and debugging                 | n/a     | ? h    |
| Documentation (READMEs, plan, AI_USAGE.md)                      | 0.5 h   | ? h    |
| **Total**                                                       | **about 10 h** | **? h** |
