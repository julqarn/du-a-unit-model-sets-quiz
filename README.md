# DU A Unit Model Sets — Quiz Web App

A Next.js 15.5 (App Router) + React 19 quiz web app for Junayed's DU A Unit
40 Model Sets: 2400 MCQs (40 sets × 60; Physics / Chemistry / Mathematics /
English, 15 each), built from the verified model-set dataset. Sets 1–10 are
the original v3 sets; sets 11–40 are much harder than sets 1–10.

Live: **https://du-a-unit-model-sets-quiz.vercel.app**

Two modes, both with answers graded server-side only:

- **Exam mode** — a full 60-question set on a timer you choose: presets
  (45 / 60 / 90 min), any custom time from 5 to 300 minutes, or no timer at
  all (untimed — no countdown, no auto-submit). Also includes a question
  palette, mark-for-review, a submit-confirm dialog, per-subject results,
  full review with solutions, and retry-wrong practice.
- **Custom exam mode ("কাস্টম পরীক্ষা")** — pick one subject, any question
  count from 5 to 100, and any time (same presets / custom 5–300 min /
  untimed as exam mode). The questions are randomly sampled without
  replacement from that subject's whole bank (600 questions across all 40
  sets), so every custom exam is a different mix. It reuses the exam
  runner: palette, mark-for-review, countdown/auto-submit, results with
  retry-wrong. Custom attempts are recorded in localStorage separately
  from set-exam history.
- **Practice mode** — one subject (15 questions) or a full set, instant
  feedback per question with the solution revealed for that question only.
  Once an option is picked it is locked, and the next question loads
  automatically (1.5 s after a correct answer, 4 s after a wrong one so the
  solution can be read; "এখানেই থাকুন" stops the auto-advance).
- **AI explanations** — on the results/review screen and in practice, every
  wrongly answered question has an "AI দিয়ে বুঝিয়ে নিন" button. It calls
  Google Gemini first through `POST /api/ai/explain`, and falls back to free
  OpenRouter models (`openrouter/free`, `google/gemma-4-26b-a4b-it:free`,
  `google/gemma-4-31b-it:free`) when Gemini fails. The route first verifies
  from the server session that the question was actually answered wrong;
  unattempted or correctly answered questions are never explained. Needs
  `GEMINI_API_KEY` and/or `OPENROUTER_API_KEY` (see below); without either
  the button reports that AI is not set up yet and everything else works
  normally.
- **Weak-topic analysis** — computed locally from attempt history in
  localStorage: a "তোমার দুর্বল টপিক" card on the home page and on the
  results screen shows the weakest chapters (at least 10 attempts each)
  with accuracy, plus per-subject accuracy. Each weak topic has a button
  that opens a custom exam prefilled with that subject.

## Data

- 2400 MCQs copied verbatim from
  `~/workspace/goals/dhaka-university-ka-unit-past-questions/hidden_files/du-model-sets-2026-12-07/data/questions_web.json`
  (sets 1–10 identical to the original v3 data; sets 11–40 are much harder).
- Lives at `data/questions.json` and is imported **only** by
  `lib/serverQuestions.js`. It is never under `public/` and answers /
  solutions are never sent to the client except through the graded
  endpoints below.

## Run locally

```bash
npm install
cp .env.example .env.local   # then set a fresh random QUIZ_HMAC_SECRET, e.g. openssl rand -hex 32
npm run dev                  # or: npm run build && npm start
```

`.env.local` is gitignored — never commit it. The secret is used to HMAC
option keys; rotate it and every outstanding session key stops working.
Production uses its own fresh secret set as the `QUIZ_HMAC_SECRET`
production env var on Vercel (never reuse the local one).

AI explanations need a Google Gemini API key: get one at
<https://aistudio.google.com/apikey> and set `GEMINI_API_KEY` in
`.env.local` (locally) and as a production env var on Vercel (Secret type).
Without it, `POST /api/ai/explain` returns 503 and the app otherwise
works normally. The key is only ever sent server-side to Google's API;
it is never logged, printed, or included in any client payload.

Backup provider: if Gemini fails, the route tries free OpenRouter models.
Get a free key at <https://openrouter.ai/keys> and set `OPENROUTER_API_KEY`
the same way. Only `:free` models are used, so the backup costs nothing;
the model list can be overridden with `OPENROUTER_MODELS` (comma-separated).

## API contract

All routes are Node-runtime server routes, JSON only, `Cache-Control: no-store`.

### Question ids

` s{set}-{subjectSlug}-{qno} ` — e.g. `s1-physics-3`.
Slugs: `physics`, `chemistry`, `mathematics`, `english`.
Question order in a set is PCME (Physics, Chemistry, Mathematics, English),
then `qno`.

### Option keys (opaque)

`key = HMAC-SHA256(secret, sessionId + ":" + questionId + ":" + optionIndex)`,
hex truncated to 16 chars. The client only ever sees keys, never indices.
Keys are bound to the session that created them — a key from one session
does not grade in another.

### `GET /api/meta`

```json
{ "total": 2400, "sets": [{ "set": 1, "subjects": {"Physics":15,"Chemistry":15,"Mathematics":15,"English":15}, "difficulty": {"easy":n,"medium":n,"hard":n}, "conceptual": n }] }
```

Counts only — no questions, no answers.

### `POST /api/exam/start` — body `{ "set": 1-40, "durationMin": 5-300 | null }`

`durationMin` is any whole number of minutes from 5 to 300, or `null`
(also `0`) for an untimed exam. Anything else (non-integer, below 5, above
300) → 400 with a clear error. Untimed exams return
`durationMin: null, expiresAt: null` and never expire, so they can be
submitted at any time.

```json
{ "examId": "<32 hex>", "durationMin": 60, "expiresAt": 1736..., "questions": [{ "id": "s1-physics-1", "set": 1, "subject": "Physics", "qno": 1, "question": "...", "passage": "...", "options": [{ "key": "a1b2c3d4e5f6a7b8", "text": "..." }] }] }
```

All 60 questions of the set, PCME order. No `answer_index`, no `solution`,
no `correct` anywhere in the payload. Sessions live in an in-memory Map
(`lib/sessions.js`) with a TTL sweep; a server restart invalidates them.

### `POST /api/exam/submit` — body `{ "examId": "...", "answers": { "s1-physics-1": "<optionKey>", ... } }`

Graded server-side from the stored answer map. Unknown/expired `examId`
→ 400. An exam is one-shot: a second submit → 400. After submission the
session is kept for 2 hours with the chosen answers (then swept) so
`/api/ai/explain` can verify attempts; it cannot be re-graded. Untimed
exams have no expiry, so they can be submitted whenever the user is ready.

```json
{ "score": 42, "total": 60, "perSubject": {"Physics": {"correct": 11, "total": 15}, ...}, "results": [{ "id": "s1-physics-1", "subject": "Physics", "chapter": "...", "topic": "...", "qno": 1, "chosenKey": "...", "correctKey": "...", "correct": true, "solution": "..." }] }
```

Unanswered questions have `chosenKey: null` and `correct: false`. Each
result also carries `chapter`/`topic` (metadata only) so the client can
record per-question history for the weak-topic analysis.

### `POST /api/exam/start-random` — body `{ "subject": "Physics"|"Chemistry"|"Mathematics"|"English", "count": 5-100, "durationMin": 5-300 | null }`

Starts a custom exam: `count` unique questions of the chosen subject,
randomly sampled without replacement from that subject's whole bank (600
questions across all 40 sets). `durationMin` follows the same rules as
`/api/exam/start` (whole minutes 5–300, or `null`/`0` for untimed).
Invalid subject, count outside 5–100, or invalid duration → 400 with a
clear error.

```json
{ "examId": "<32 hex>", "durationMin": 25, "expiresAt": 1736..., "subject": "Chemistry", "count": 10, "questions": [ /* same answer-free shape as exam, shuffled order */ ] }
```

No `answer_index`, no `solution`, no `correct` anywhere in the payload.
Graded by the shared `/api/exam/submit` route, exactly like a set exam
(one-shot, timed expiry / untimed never expires).

### `POST /api/quiz/start` — body `{ "set": 1-40, "subject": "Physics"|"Chemistry"|"Mathematics"|"English" (optional), "shuffle": true|false (optional) }`

```json
{ "sessionId": "<32 hex>", "questions": [ /* same answer-free shape as exam */ ] }
```

Without `subject`, all 60 questions of the set in PCME order; with
`shuffle: true` the question order is shuffled. Quiz sessions expire after
2 hours. Each answer response also carries the question's `chapter` /
`topic` (metadata only, revealed together with the solution).

### `GET /api/ai/explain` — `{ "configured": true|false, "providers": { "gemini": true|false, "openrouter": true|false } }`

Whether the server has a `GEMINI_API_KEY` and/or `OPENROUTER_API_KEY`
configured. No key material is ever returned.

### `POST /api/ai/explain` — body `{ "sessionId" | "examId": "...", "questionId": "s1-physics-1" }`

Returns a short AI explanation in easy Bengali for a question the user
answered **wrong**: why the correct answer is right, why their choice was
wrong, and the key concept/formula. The server verifies from its session
store first — exams must be submitted with that question answered, and
practice questions must be in the session's answered map with
`correct === false`. Unattempted questions → 403, correctly answered
questions → 400, unknown/expired session → 400, more than 20 explanations
in one session → 429. Without either key → 503 ("AI ব্যাখ্যা এখনো
সেট করা হয়নি"). Gemini is tried first (10 s per model), then free
OpenRouter models (12 s per model); if all fail → 502 with a friendly
message and the upstream status.

```json
{ "explanation": "...", "provider": "gemini" | "openrouter" }
```

### `POST /api/quiz/answer` — body `{ "sessionId": "...", "questionId": "s1-physics-1", "optionKey": "..." }`

Reveals **only that one question's** solution:

```json
{ "correct": true, "correctKey": "...", "solution": "..." }
```

Unknown question → 404; unknown/expired session → 400. Re-answering the
same question returns the same result (idempotent).

### `GET /api/question/[id]?sessionId=...`

Answer-free question (same shape as a start-payload item). `sessionId` is
optional; without it, option keys are bound to the question id itself.

`GET /api/question/[id]?sessionId=...&reveal=1` returns the question plus
`solution` and `correctKey` **only if that question was already answered**
in the session — otherwise 403. Missing `sessionId` with `reveal=1` → 400;
unknown/expired session → 400; unknown question → 404.

### Error shape

`{ "error": "<message>" }` with status 400 (bad input / unknown or expired
session), 403 (reveal before answering), 404 (question not in session /
not found).

## Answer-protection design

- The question bank (`data/questions.json`) is a server-only import. There
  is no `public/` directory, so nothing under `data/` is ever served as a
  static asset (`/questions.json` and `/data/questions.json` both 404).
- Start payloads (`/api/exam/start`, `/api/exam/start-random`,
  `/api/quiz/start`) and `/api/meta`
  contain no `answer_index`, `solution`, or `correct` field — verified by
  field-name inspection of live payloads (the word "correct" only appears
  inside two English question wordings, e.g. "grammatically correct
  sentence", never as a field or value that reveals an answer).
- The client only ever sees opaque HMAC option keys. Grading happens
  server-side from the stored per-session answer map.
- Keys are bound to the session that created them: a key from one session
  scores 0 in another session (verified by a cross-session exam submit and
  a cross-session quiz answer).
- Solutions are revealed only after grading: the full result set on exam
  submit, or one question at a time on quiz answer. The built client bundle
  contains no `answer_index` and no answer data — `solution` appears only
  as the property the UI reads from server-graded responses.
- Sessions are in-memory (`lib/sessions.js`): a server restart or redeploy
  invalidates outstanding exams/quizzes. This is a deliberate trade-off for
  a single-instance deployment; a database would be needed for
  multi-instance persistence.
- Honest limit: no web app can fully hide content the browser must display.
  This design keeps answers out of payloads, bundles and static assets, but
  a determined user can still read questions/solutions once they are shown
  on screen.

## Fonts

`next/font/google`: Hind Siliguri for Bengali text, Anek Bangla for
numbering / numeric content only (`.num` / `[data-numeric]` in
`app/globals.css`).

## Deploy

Vercel project `julqarn/du-a-unit-model-sets-quiz` (production branch is the
deployed source). Pushes to `main` on GitHub auto-deploy to production
through the connected Git integration.

```bash
/usr/bin/vercel --prod   # from the project directory, signed in as julqarn
```

`QUIZ_HMAC_SECRET` is set as a Production env var on Vercel (Secret type).
After changing it, redeploy so the new value takes effect.

## GitHub

Source lives at <https://github.com/julqarn/du-a-unit-model-sets-quiz>
(`main` branch). Pushes to `main` auto-deploy to production on Vercel
through the connected Git integration (verified end-to-end: a push after
connecting the repo produced a Git-triggered production deployment).

```bash
git remote add origin https://github.com/julqarn/du-a-unit-model-sets-quiz.git
git branch -M main
git push -u origin main
```

`.env.local`, `node_modules/`, `.next/` and `.vercel/` are gitignored and
never pushed.
