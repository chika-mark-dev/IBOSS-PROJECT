# IBOSS CBT: Frontend

The web client for the IBOSS computer-based test platform. Students take timed multiple-choice exams. Admins create exams, manage questions and release them.

The browser only displays. The server owns the clock, the grading and the answer key (see the [root README](../README.md) for the full system and the [backend README](../backend/README.md) for the API).

**Live app:** https://iboss-cbt-system.vercel.app/login
**API:** https://iboss-project-1.onrender.com

> The backend runs on a free Render plan and sleeps when idle. The first request after a pause can take up to a minute, so the first login may be slow or fail. Wait and try again.

Markers used while drafting: **[VERIFY]** means check against the code, **[TODO]** means not done yet. Remove all of them before submitting.

---

## 1. Stack

| Part      | Choice                                                   |
| --------- | -------------------------------------------------------- |
| Framework | React with TypeScript                                    |
| Build     | Vite                                                     |
| Routing   | `react-router-dom`                                       |
| Network   | The built-in `fetch`, wrapped in one API client          |
| Styling   | Plain CSS in one file (`src/index.css`), no UI library   |
| State     | React state and one small auth context, no state library |

There are no runtime dependencies beyond React and `react-router-dom`.

---

## 2. Prerequisites

- Node.js 20.19 or newer and npm **[VERIFY version]**
- The backend running, for local development (see section 4)

---

## 3. Install and run

```bash
cd frontend
npm install
npm run dev
```

The app runs at `http://localhost:5173`. Start the backend first (`npm run start:dev` in `backend/`, port 3000).

### Scripts

| Command           | What it does                                                 |
| ----------------- | ------------------------------------------------------------ |
| `npm run dev`     | Vite dev server with the `/api` proxy                        |
| `npm run build`   | Type-check with `tsc -b`, then a production build in `dist/` |
| `npm run preview` | Serve the production build locally                           |
| `npm run lint`    | Lint **[VERIFY: script exists]**                             |

`npm run build` must finish with no TypeScript errors before every push.

### Configuration

The frontend needs **no `.env` file**. Every API call goes to `/api/...` and something in front of the app forwards it to the backend:

| Where it runs       | What forwards `/api`          | Forwards to                               |
| ------------------- | ----------------------------- | ----------------------------------------- |
| `npm run dev`       | The proxy in `vite.config.ts` | `http://localhost:3000` (prefix stripped) |
| Vercel (production) | The rewrites in `vercel.json` | `https://iboss-project-1.onrender.com`    |

Because the browser only ever talks to one origin, the backend needs no CORS configuration. If your local backend uses another port, change `target` in `vite.config.ts`.

---

## 4. Features

**Everyone**

- Register and log in. A sidebar shows Dashboard and Profile, the user's name and role, and a Log out button.
- Profile page with name, email, role and a Settings section.
- A large "IBOSS CBT SYSTEM" title on every page.

**Student**

- Dashboard with summary tiles and the released exams as cards.
- Each exam card shows **Start exam**, **Resume exam** (a session is in progress) or **View result** (the session is closed). This uses `GET /sessions` **[VERIFY: route built and deployed]**. If that call fails, every card falls back to Start exam.
- Exam screen: a countdown from the server, one question at a time, a question navigator, and answers that save as you click.
- Refresh safe: the session, the saved answers and the time left all come back from the server.
- Submit with a confirmation that warns about unanswered questions. At 00:00 the exam submits itself.
- Result page with the student's name, score, percentage, pass or fail, and a per-question breakdown.

**Admin**

- Dashboard with summary tiles and every exam, with Draft, Released and Locked badges, and a Release button.
- Create exam page (title, duration, pass mark).
- Manage page for one exam: edit or delete the exam, and add, edit or delete its questions. The correct answer is chosen with a radio button.
- Edit and delete controls are disabled once an exam is locked, with an explanation.
- A screen for students' results is **not built** **[TODO or known limitation]**. The backend routes exist: `GET /exams/:examId/results` and `GET /exams/:examId/results/:sessionId`.

---

## 5. Routes

| Path                   | Page                                                      | Who      |
| ---------------------- | --------------------------------------------------------- | -------- |
| `/login`, `/register`  | Login, register                                           | public   |
| `/dashboard`           | Students see their exams. Admins see the admin dashboard. | any user |
| `/profile`             | Name, email, role, Log out                                | any user |
| `/sessions/:id`        | The exam screen                                           | student  |
| `/sessions/:id/result` | Result and breakdown                                      | student  |
| `/admin/exams/new`     | Create an exam                                            | admin    |
| `/admin/exams/:id`     | Manage an exam and its questions                          | admin    |

`/exams` and unknown paths redirect to `/dashboard`.

Two route guards wrap the pages. `RequireAuth` sends a logged-out visitor to `/login`. `RequireAdmin` sends a non-admin to `/dashboard`. **These guards only hide screens.** The server enforces every rule with 401 and 403, so a student who types an admin URL still cannot read or change anything.

---

## 6. Project structure

```
frontend/
  index.html
  vercel.json              rewrites for production (API forward + page reload fallback)
  vite.config.ts           dev proxy
  src/
    main.tsx               router and auth provider
    App.tsx                the route table
    index.css              all styles
    api/
      client.ts            the ONLY file that calls fetch; typed errors; token refresh
      auth.ts              login, register, logout
      users.ts             GET /users/me
      exams.ts             student exam list
      sessions.ts          start, get, save answer, submit, result, my sessions
      adminExams.ts        admin exam calls
      adminQuestions.ts    admin question calls
      types.ts             one type per API response shape
    auth/
      tokenStore.ts        the ONLY file that touches the stored tokens
      AuthContext.tsx      who is logged in, shared by every page
      RequireAuth.tsx      route guard
      RequireAdmin.tsx     route guard (admin)
    admin/
      buildQuestionInput.ts  the 0-based correctIndex rule, one pure function
    components/
      Layout.tsx           title, sidebar and page area
      Countdown.tsx        the exam timer
      QuestionNavigator.tsx
      QuestionForm.tsx     shared by add and edit question
    pages/
      LoginPage, RegisterPage, DashboardPage, ExamListPage,
      ExamSessionPage, ResultPage, ProfilePage,
      AdminDashboardPage, CreateExamPage, AdminExamPage
```

Each folder has one job. Pages never call `fetch` or touch `localStorage` directly.

---

## 7. How it works

### The API client

`request()` in `api/client.ts` adds the `Authorization` header, converts failures into an `ApiError` that carries the HTTP status, and returns parsed JSON (or nothing for a 204). Screens use the status to tell cases apart: 409 means time is up or the session is closed, 404 means not found, and status 0 means the network is down.

### Token refresh during an exam

The access token lives 15 minutes and an exam can last longer, so a save could fail halfway through. On a 401 the client calls `POST /auth/refresh` once, stores the new tokens, and repeats the original request. The refresh token is rotated on every use, so all requests that fail at the same moment **share one refresh call**. A network failure never signs the user out. If the refresh itself is rejected, the tokens are cleared and the user goes to `/login`. The exam state lives on the server, so after signing in again, pressing Start resumes the same session.

### The countdown

`Countdown` takes the server's `remainingSeconds` and computes a deadline (`now + remainingSeconds`), then shows `deadline - now` every half second. Counting ticks would drift when a browser slows a background tab, but a deadline stays correct. Every answer save returns a fresh `remainingSeconds`, which re-syncs the countdown. At 00:00 it calls submit exactly once. The browser clock only decides when to ask. The server decides whether the submit was on time.

### Saving answers

Clicking an option marks it at once and saves in the background. A per-question click counter makes sure an old failed request cannot undo a newer choice. A 409 on save means time is up or the session is closed, so the page asks the server for the session state and goes to the result if it is closed.

### Submitting

The Submit button is disabled while any save is still in flight, so the last answer cannot be lost. A guard stops a manual submit and the 00:00 auto-submit from both firing. If a submit fails, the page shows a Retry button and never leaves the student stuck.

### Refresh restores everything

The exam page loads from `GET /sessions/:id`. Answers, the navigator and the time left all come from the server. If the session is already closed, the page goes straight to the result.

### The question navigator

A question counts as answered when its id is a key in the session's `answers`. The check is `id in answers`, so option A (index 0) counts correctly. A truthiness check would get that wrong.

### Session statuses

The backend stores `IN_PROGRESS`, `SUBMITTED`, `EXPIRED` and `ABANDONED` (uppercase). The frontend uses these values exactly as the server sends them, with no conversion. `ABANDONED` is never set by the backend. A session closed because time ran out, including a late submit, is `EXPIRED`.

### The admin question form

Options are labelled A to D, with a radio for the correct one, and the form sends a 0-based `correctIndex` (option C is 2). An off-by-one here would silently mis-grade every exam, so the rule lives in one pure function (`admin/buildQuestionInput.ts`) used by both add and edit. It gets a test **[TODO: see section 9]**. New questions get the next free `position` automatically.

---

## 8. Security decisions

- **Token storage: `localStorage`.** The API returns tokens in the response body, and localStorage keeps the frontend independent of cookie and CORS settings on the backend. The trade-off is that any cross-site scripting flaw could read the tokens. Mitigations: the access token is short-lived (15 minutes), the refresh token (7 days) is rotated on every use, and React escapes all rendered text. In production I would move the refresh token to an httpOnly, SameSite cookie. **[VERIFY token lifetimes against the auth config]**
- The answer key never reaches the student screens before the result: the session response has only `id`, `text` and `options`, and the frontend never computes a score.
- Role-based screens are a convenience only. The server is the real gate.
- Secrets never live in the frontend. There is no `.env` and no key in the bundle.

---

## 9. Tests

There are **no automated frontend tests yet** **[TODO]**. The screens were checked by hand against a running backend.

Planned: a Vitest unit test for `buildQuestionInput`, proving that option C sends `correctIndex: 2` and that a blank option, missing text, or no chosen answer is rejected. It is a pure function, so it needs no browser or backend.

The required backend tests are described in the [root README](../README.md).

---

## 10. Deployment

Hosted on Vercel from this repository.

| Setting               | Value           |
| --------------------- | --------------- |
| Root directory        | `frontend`      |
| Framework preset      | Vite            |
| Build command         | `npm run build` |
| Output directory      | `dist`          |
| Environment variables | none            |

`vercel.json` holds two rewrites, in this order:

1. `/api/:path*` goes to `https://iboss-project-1.onrender.com/:path*`. This is the production version of the dev proxy.
2. Everything else goes to `/index.html`, so reloading a deep link such as `/sessions/<id>` works.

Vercel builds on Linux, which is case-sensitive: every import must match its filename exactly. Pushing to `main` redeploys automatically.

---

## 11. Known limitations

- **Free hosting cold start.** The Render backend sleeps when idle, and Vercel's proxy may time out on the first request.
- **No frontend tests yet** (section 9).
- **No admin results screen.** The backend routes exist. **[TODO or keep as a limitation]**
- **Four options per question.** The labels A to D and the admin form support up to four options.
- **No pagination.** Exam lists and question lists load in full.
- **No offline mode.** If the connection drops, an unsaved answer is rolled back and the student sees a message. Saved answers and the timer are safe on the server.
- **Role in the token.** A demoted admin keeps access until the access token expires (15 minutes), because the role is read from the token.
- **Minimal accessibility work.** Labels, focus rings and an `aria-label` on the navigator are in place, but there has been no full screen-reader audit.

---

## 12. Troubleshooting

| Symptom                                                  | Likely cause                                                                        |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Login or any API call fails right after opening the site | The backend is waking from sleep. Wait a minute and retry.                          |
| API calls return 404 on Vercel                           | `vercel.json` is missing from `frontend/`, or the root directory is not `frontend`. |
| Reloading `/dashboard` gives a 404                       | The second rewrite in `vercel.json` is missing.                                     |
| "Could not load your profile" on the dashboard           | `GET /users/me` is failing. Test it against the backend.                            |
| Every exam shows "Start exam" even after completing it   | `GET /sessions` is failing. Check it against the backend.                           |
| Build fails with "Could not resolve ./path/File"         | The import's letter case does not match the filename. Linux is case-sensitive.      |

### Screenshots **[TODO]**

```
docs/screenshots/student-dashboard.png
docs/screenshots/exam-screen.png
docs/screenshots/result-page.png
docs/screenshots/admin-manage-exam.png
```
