# AI Usage

## Summary

Claude (Anthropic, in chat) was the only AI tool I used on this project. I used it as a junior pair-programmer that I direct and check, not as an author. I made the design decisions and owned the architecture. Claude proposed options, drafted code and tests, and explained concepts when I asked. Everything it produced was run, tested and, where it was wrong, corrected by me before it stayed in the repository.

The balance is different on each side of the project. On the backend, I designed and wrote authentication, authorization and the exams module myself, and Claude drafted the timer, grading and sessions code against rules I set. On the frontend, Claude drafted most of the code in small steps that I directed, ran, reviewed and corrected, and I made the product and interface decisions. Section 3 lists the decisions where I changed Claude's proposal, and section 4 lists the errors I found in its output.

---

## 1. Tool and scope

**Claude (Anthropic), chat.** Used as a design sounding board, a code and test drafter, a debugging aid, and a documentation helper. No other AI tool was used.

| Area                              | My part                                                                                                                                                                                                                                                                                 | Claude's part                                                                                     |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Authentication                    | Designed and built all of it myself: users, registration, login, refresh and logout, tokens. Claude never saw this code and wrote none of it.                                                                                                                                           | None                                                                                              |
| Authorization                     | Chose the approach in my own plan before involving the AI: a role guard on the admin controllers, an ownership check on sessions, and a test that calls every admin route as a student. Wrote the `@Roles()` decorator on my own `Role` enum, and wired the guards and my JWT strategy. | Drafted the guard, the `@CurrentUser()` decorator and the 401/403 test for me to review and adapt |
| Architecture and scope            | Chose the stack, the 6-table data model, module boundaries and one-way dependencies, the schedule and the cut order. Made the final call on every decision.                                                                                                                             | Set out options and trade-offs for each decision                                                  |
| Exams module                      | Built and tested it myself                                                                                                                                                                                                                                                              | Reviewed                                                                                          |
| Timer, grading, sessions, shuffle | Decided the rules: server-only clock, a 10-second grace window, a whole-number pass check, session start as one transaction, a row lock on submit. Created the files, wired the modules, ran every call and fixed what broke.                                                           | Drafted the services and the unit tests                                                           |
| Admin results API                 | Decided that admins need per-exam and per-student results, and which routes and fields to expose. Wired the code into my modules and tested it.                                                                                                                                         | Drafted the service methods and the controller                                                    |
| Frontend                          | Chose the stack and the route structure, directed the build one step at a time, ran each step against the real API, and decided the product behaviour and the interface (section 3). Caught the bugs in section 4.                                                                      | Drafted the React code, the API client, the stylesheet and the seed scripts, one step per request |
| Deployment                        | Set up and configured the hosts, the database and the environment variables. Diagnosed failures from the real logs.                                                                                                                                                                     | Suggested the Vercel rewrite and the build settings                                               |
| Debugging                         | Checked every suggestion against the real error, the real code and the database                                                                                                                                                                                                         | Proposed possible causes for errors I pasted in                                                   |
| Documentation                     | Corrected the facts and checked every command and name                                                                                                                                                                                                                                  | Helped structure the READMEs and this file                                                        |

---

## 2. How I kept AI output under control

These were my working rules. They are how I caught the problems in section 4.

1. **Explanation before code.** I asked for what the code does and how, step by step, before accepting any code. This kept me in charge of the design and let me spot wrong assumptions early.
2. **One step at a time.** I worked in small steps, each with a clear check, and I did not move on until the step passed. When Claude jumped ahead, I stopped it and went back.
3. **My code is the source of truth.** I pushed back when the AI structured things differently from my project. For example, I kept my generated `CommonService` as the clock instead of a new `Clock` class, and the AI adapted to my structure.
4. **Assumptions must be visible.** I made the AI mark guessed names, and I verified each one against my files. It had guessed my exam class name and written import paths for files it had never seen.
5. **Trust the database, not the code.** After entity changes I checked the real tables in Neon, and I read the generated SQL in error logs. I list the real table and column names before running any SQL the AI supplies.
6. **Reproduce before fixing.** For frontend bugs I used the browser console and the Network tab to see the real requests and statuses, and I confirmed the facts in the database before accepting a diagnosis.
7. **Test before moving on.** Each step was exercised with real requests, then with automated tests: unit tests for the timer, grading, clock and shuffle, and an end-to-end test that calls every admin route without a token (401) and as a student (403). **[FILL IN: add the required tests 1 and 4 here once they exist and pass.]**
8. **Check dependencies against my versions.** The AI told me to install a package that does not support my TypeORM version. I caught it from the install error, and documented the workaround in the README instead of hiding it.

---

## 3. Where I made the decision, not the AI

These are product and design calls where I directed the work or changed Claude's proposal.

| Decision                       | Claude's proposal                                                                                  | What I decided                                                                                                                                                                                |
| ------------------------------ | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard and navigation       | A header with a navigation link and a logout button on each page                                   | Login routes to a role-based dashboard: students see their available exams, and admins get the exam actions (create, edit, release). The profile page holds Settings, and logout lives there. |
| Admin exam management          | Described the exam detail call as returning the exam's questions                                   | One Manage page per exam, using two separate calls: the exam by id, and its questions by exam id. I corrected the contract (see section 4).                                                   |
| Visibility of unreleased exams | I wanted students to see that a draft exists but be unable to start it. Claude advised against it. | After weighing the cost and the privacy of drafts, I kept released-only visibility, and recorded the decision.                                                                                |
| Exam list buttons              | Start button only                                                                                  | I asked for the button to change to Resume or View result once an exam has been taken. This needed a new read-only endpoint, which Claude drafted and I decided to ship.                      |
| Interface design               | A simple top bar and a plain list of exams                                                         | I rejected two iterations of the styling as unfinished and asked for a proper console-style dashboard. The sidebar layout, summary tiles and exam cards came from that direction.             |
| Branding                       | Page titles per screen                                                                             | One large, consistent "IBOSS CBT SYSTEM" title on every page.                                                                                                                                 |
| Token storage                  | Compared localStorage with an httpOnly cookie                                                      | Chose localStorage, with the reason and the trade-off written into the README.                                                                                                                |

---

## 4. Errors in the AI's output that I caught

### 4.1 A duplicated column that made every insert fail (backend)

**What happened.** My first test of `POST /exams/:id/questions` returned a 500. The server log showed:

```
null value in column "exam_id" of relation "questions" violates not-null constraint
INSERT INTO "questions"("id", "examId", "text", "options", "correctIndex", "position", "exam_id") ...
```

**What was wrong.** The AI's `QuestionEntity` described the link to an exam in two unconnected ways: a plain `examId` column and a `@ManyToOne` relation. TypeORM created **two columns**, `examId` and `exam_id`. My service filled one, and the database required the other. The same log showed that the columns were camelCase when the plan said snake_case: the naming strategy we had agreed on had never been switched on.

**How I caught it.** I read the failing `INSERT` itself and saw `"examId"` and `"exam_id"` in the same statement. I asked why the entity held what looked like the same field twice. A shallower read would have treated it as a missing value in my service and sent me to the wrong place.

**How I fixed it.**

1. Gave the plain column and the relation the same database column name, so TypeORM treats them as one: `@Column({ name: 'exam_id' })` and `@JoinColumn({ name: 'exam_id' })`.
2. Turned on `SnakeNamingStrategy`. The package refused to install because it declares support only for TypeORM 0.x, so I added `backend/.npmrc` with `legacy-peer-deps=true` and documented the trade-off.
3. Schema sync cannot rename columns, and the server failed on start with `column "duration_minutes" of relation "exams" contains null values`. I dropped and recreated the development schema in Neon, then confirmed that `questions` had one `exam_id` and one `correct_index` and no camelCase columns.
4. Re-ran the six question checks (create, list, bad input, edit, locked exam, delete) until all passed.

### 4.2 A student could not open an exam: a status mismatch and a redirect loop (frontend)

**What happened.** After deployment, students could not take an exam. The page moved from "loading" straight to the result page. The browser console showed the same request repeating: `GET /sessions/<id>/result` returning **409**.

**What was wrong.** The two pages were sending the student back and forth:

1. The exam page loaded the session, saw a status that was not `in_progress`, and redirected to the result page.
2. The result page asked for the result, got a 409 ("session is still in progress"), and redirected back to the exam page.

Claude's frontend had compared the status against lowercase strings such as `in_progress`, because it had never seen my enum. My backend stores `IN_PROGRESS`, `SUBMITTED` and `EXPIRED` in uppercase, so every session looked finished.

**How I caught it.** I reported the symptom with the console output, then went to the database. I queried Neon for the stored status values and for the enum labels, and checked the backend with `grep`. The backend was consistent with its own tested constants, which showed that the wrong assumption was in the frontend. I also asked the right question: why would my backend need to change when it was already correct?

**How I fixed it.** Claude first offered a function that converted the status to lowercase. I chose the simpler design instead: the frontend uses the backend's values exactly as they are, so both sides share one vocabulary and there is no conversion layer to maintain. The result page also stops redirecting on a 409 and shows a message instead, so the two pages can never ping-pong again. **[VERIFY: this guard is in the final code]**

**What it changed in my practice.** When I read the enum I also found a value, `ABANDONED`, that no code sets. I confirmed it with `grep` and documented it as an unused leftover instead of guessing what it did. The same session showed Claude using the wrong table name in its SQL (`exam_sessions`; the real table is `exam_session`), so I now check `information_schema` before running any SQL the AI writes.

### 4.3 An API contract the AI got wrong, and screens it left out (frontend)

While reviewing the first frontend steps against my own API, I found three problems:

- **Exam and questions.** Claude planned the admin Manage page as if the exam-by-id call also returned the questions. In my API the exam routes never return questions, and the questions belong to an exam id and have their own routes. I corrected the design to two independent calls, with separate loading and error handling.
- **Missing registration pieces.** The first version had no registration page at all, and the form it later produced left out the `name` field that my registration requires.
- **A route that was never registered.** The **Manage** button on the admin dashboard led nowhere, because the page existed but its route was missing from the route table.

I found each of these by using the screens against the real API, and I sent the corrections back with the exact contract. Claude then rebuilt the pieces to match it.

### 4.4 The current-user endpoint (backend)

Claude drafted `GET /users/me`, which I use to show the signed-in student's name on the result page and in the sidebar. The draft assumed what my `@CurrentUser()` decorator returns and which `UsersService` method to call, and it marked those names as assumptions. I corrected the handler to match my real decorator and service **[FILL IN: one sentence on exactly what differed, for example the field name]**, and tested it before the frontend depended on it. Because the endpoint can return user data, I also made it list the fields it returns one by one, so the password hash can never leave the server.

### 4.5 A smaller catch: a missing JWT strategy

The AI assumed my JWT strategy was already registered. My `AuthModule` had no strategy at all, because my public routes never needed one. I found this by comparing its advice with my module file, and registered the strategy before the first guarded route could fail with "Unknown authentication strategy".

---

## 5. What I would do differently

- Ask for my real files to be read before any entity or module code is written, so guesses never get written in the first place.
- Give the AI my real enums, status values and API shapes at the start of the frontend work, instead of letting it assume them. The redirect loop in 4.2 came from one guessed string.
- Run a short schema check in Neon after every entity change, as a habit from the first day.
- Write the end-to-end tests for the required behaviours earlier, next to the features, not after them.

---

## 6. My view on using AI

AI sped up the structural work: module wiring, a whole frontend, test scaffolding and documentation. It was weakest where it could not see my real code, because it filled the gaps with confident guesses that looked plausible. Every serious bug in this project came from one of those guesses, and every one was found by running the code against the real database and the real API. The approach that worked was to keep the design in my hands, ask for explanations before code, work in small checked steps, make assumptions visible, and verify each step against real data. I am comfortable explaining and defending every part of this codebase, including the parts the AI drafted.
