import { NextResponse } from "next/server";
import { getQuestionById, NO_STORE, optionIndexFromKey } from "../../../../lib/serverQuestions";
import { getSession, MAX_EXPLAIN_PER_SESSION } from "../../../../lib/sessions";
import { verifySessionToken } from "../../../../lib/sessionToken";

export const runtime = "nodejs";

// The versioned Flash names keep being retired by the API (2.5-flash and
// 2.0-flash both 404 now; 3.8-flash hangs/503s under load), so try the
// lightweight model first, then the rolling alias. One attempt per model and
// a short timeout: Gemini is the primary, OpenRouter (below) is the backup,
// and the whole chain must stay inside the serverless time budget.
const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-flash-latest"];
const GEMINI_TIMEOUT_MS = 10000;

// OpenRouter free models, verified against https://openrouter.ai/api/v1/models
// on 2026-12-08 (the free roster rotates; override with OPENROUTER_MODELS as
// a comma-separated list if a name retires). Spread across providers so one
// overloaded upstream cannot block the whole backup: Gemma 4 kept returning
// 429 "Provider returned error" for this key, so the list now leads with
// Nvidia/Recursive/Liquid models. Needs a free OPENROUTER_API_KEY (openrouter.ai/keys).
const OPENROUTER_MODELS = (process.env.OPENROUTER_MODELS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
if (OPENROUTER_MODELS.length === 0) {
  OPENROUTER_MODELS.push(
    "nvidia/nemotron-3.5-lightning:free",
    "recursive/flint-latest:free",
    "liquid/lfm-3-1.7b:free",
  );
}
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const OPENROUTER_TIMEOUT_MS = 10000;

// English questions use A B C D labels; PCM use ক খ গ ঘ.
const BN_LETTERS = ["ক", "খ", "গ", "ঘ"];
const EN_LETTERS = ["A", "B", "C", "D"];
const SUBJECT_BN = {
  Physics: "পদার্থবিজ্ঞান",
  Chemistry: "রসায়ন",
  Mathematics: "গণিত",
  English: "ইংরেজি",
};

function providersConfigured() {
  return {
    gemini: Boolean(process.env.GEMINI_API_KEY),
    openrouter: Boolean(process.env.OPENROUTER_API_KEY),
  };
}

function isConfigured() {
  const p = providersConfigured();
  return p.gemini || p.openrouter;
}

/** GET /api/ai/explain — { configured, providers: { gemini, openrouter } } (no key material ever leaves the server). */
export async function GET() {
  return NextResponse.json(
    { configured: isConfigured(), providers: providersConfigured() },
    { headers: NO_STORE },
  );
}

function optionLabel(subject, index) {
  const letters = subject === "English" ? EN_LETTERS : BN_LETTERS;
  return letters[index] || String(index + 1);
}

function buildPrompt({ q, chosenIndex, correctIndex }) {
  const lines = q.options.map(
    (text, i) => `${optionLabel(q.subject, i)}. ${text}`,
  );
  return [
    "তুমি ঢাকা বিশ্ববিদ্যালয় A ইউনিট (বিজ্ঞান) ভর্তি পরীক্ষার একজন শিক্ষক। নিচের MCQ প্রশ্নটি একজন শিক্ষার্থী ভুল উত্তর দিয়েছে। সহজ বাংলায়, সংক্ষেপে ব্যাখ্যা করো — মোট ১০০-১৫০ শব্দের বেশি নয়।",
    "",
    `বিষয়: ${SUBJECT_BN[q.subject] || q.subject} | অধ্যায়: ${q.chapter || "-"} | টপিক: ${q.topic || "-"}`,
    "",
    `প্রশ্ন: ${q.question}`,
    ...lines,
    "",
    `শিক্ষার্থীর উত্তর: ${optionLabel(q.subject, chosenIndex)}. ${q.options[chosenIndex]}`,
    `সঠিক উত্তর: ${optionLabel(q.subject, correctIndex)}. ${q.options[correctIndex]}`,
    `সংক্ষিপ্ত সমাধান: ${q.solution || "-"}`,
    "",
    "ফরম্যাটের নিয়ম (অবশ্যই মানতে হবে):",
    "— কোনো ভূমিকা, শুভেচ্ছা বা 'চলো বুঝে নেওয়া যাক' ধরনের বাক্য লিখো না; সরাসরি ১ নম্বর অংশ দিয়ে শুরু করো।",
    "— ঠিক তিনটি অংশ, প্রতিটি নিজের লাইনে, এই শিরোনামে, কোনো ** বা মার্কডাউন ছাড়া:",
    "১. কেন সঠিক: (মূল ধারণা বা সূত্রসহ, ১-২টি ছোট বাক্য)",
    "২. তোমার উত্তর কেন ভুল: (কোন ভুল ধারণা থেকে এমন উত্তর আসে, ১-২টি ছোট বাক্য)",
    "৩. মূল নিয়ম: (এই টপিকের নিয়ম/সূত্রটি এক লাইনে)",
    "— অপশনের পুরো লেখা আবার কপি করো না; শুধু অপশনের চিহ্ন (ক/খ/গ/ঘ বা A/B/C/D) উল্লেখ করো।",
    "— গাণিতিক প্রশ্ন হলে ৩ নম্বর অংশের আগে সংক্ষিপ্ত ধাপে ধাপে হিসাব দেখাও।",
  ].join("\n");
}

async function callGeminiOnce(model, prompt, key) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": key,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.3, maxOutputTokens: 600 },
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      // Capture Google's error message (no key material) for diagnosis.
      const errBody = await res.json().catch(() => null);
      const detail = errBody?.error?.message
        ? String(errBody.error.message).slice(0, 200)
        : null;
      return { ok: false, status: res.status, detail };
    }
    const data = await res.json().catch(() => null);
    const text = data?.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || "")
      .join("")
      .trim();
    if (!text) return { ok: false, status: 502 };
    return { ok: true, text };
  } catch (e) {
    if (e?.name === "AbortError") return { ok: false, status: 504 };
    return { ok: false, status: 502 };
  } finally {
    clearTimeout(timer);
  }
}

async function askGemini(prompt) {
  const key = process.env.GEMINI_API_KEY;
  let last = { ok: false, status: 502 };
  for (const model of GEMINI_MODELS) {
    last = await callGeminiOnce(model, prompt, key);
    if (last.ok) return { ...last, provider: "gemini" };
    console.error(`[ai/explain] gemini/${model} failed ${last.status}${last.detail ? `: ${last.detail}` : ""}`);
    // Any failure moves to the next model; the last error is reported.
  }
  return last;
}

async function callOpenRouterOnce(model, prompt, key) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OPENROUTER_TIMEOUT_MS);
  try {
    const res = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
        "HTTP-Referer": "https://du-a-unit-model-sets-quiz.vercel.app",
        "X-Title": "DU A Unit Model Sets Quiz",
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: prompt }],
        temperature: 0.3,
        max_tokens: 600,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      // Capture OpenRouter's error message (no key material) for diagnosis.
      const errBody = await res.json().catch(() => null);
      const detail = errBody?.error?.message
        ? String(errBody.error.message).slice(0, 200)
        : null;
      return { ok: false, status: res.status, detail };
    }
    const data = await res.json().catch(() => null);
    const text = (data?.choices?.[0]?.message?.content || "").trim();
    if (!text) return { ok: false, status: 502 };
    return { ok: true, text };
  } catch (e) {
    if (e?.name === "AbortError") return { ok: false, status: 504 };
    return { ok: false, status: 502 };
  } finally {
    clearTimeout(timer);
  }
}

async function askOpenRouter(prompt) {
  const key = process.env.OPENROUTER_API_KEY;
  let last = { ok: false, status: 502 };
  for (const model of OPENROUTER_MODELS) {
    last = await callOpenRouterOnce(model, prompt, key);
    if (last.ok) return { ...last, provider: "openrouter" };
    console.error(`[ai/explain] openrouter/${model} failed ${last.status}${last.detail ? `: ${last.detail}` : ""}`);
    // Any failure moves to the next free model; the last error is reported.
  }
  return last;
}

/** Gemini first, OpenRouter free models as backup. Returns { ok, text?, provider?, status?, detail? }. */
async function askAI(prompt) {
  const providers = providersConfigured();
  let last = { ok: false, status: 502 };
  if (providers.gemini) {
    last = await askGemini(prompt);
    if (last.ok) return last;
  }
  if (providers.openrouter) {
    const backup = await askOpenRouter(prompt);
    if (backup.ok) return backup;
    last = backup;
  }
  return last;
}

/**
 * POST /api/ai/explain — body { sessionId | examId, questionId, chosenKey? }
 *
 * The question must have been answered WRONG in that session: for exams the
 * session must be submitted and the chosen answer recorded; for practice
 * the question must be in the session's answered map with correct === false.
 * Unattempted questions (403) and correctly answered questions (400) are
 * never explained, so the correct answer can never be extracted for a
 * question the user has not attempted.
 *
 * Fallback: when the in-memory session is gone (redeploy / another
 * instance), the client sends the chosen option key it already holds from
 * the graded result. The session id is a signed token, so the server can
 * verify the question was in that session and decode the chosen answer
 * from the key — the key itself is proof of an attempt, and a correct
 * choice is still refused. Expiry is not enforced here, so explanations
 * still work after a long exam whose token has expired.
 */
export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const sessionId = body.sessionId || body.examId;
  const qid = body.questionId;

  if (!sessionId || typeof sessionId !== "string") {
    return NextResponse.json(
      { error: "sessionId প্রয়োজন" },
      { status: 400, headers: NO_STORE },
    );
  }
  if (!qid || typeof qid !== "string") {
    return NextResponse.json(
      { error: "questionId প্রয়োজন" },
      { status: 400, headers: NO_STORE },
    );
  }

  const session = getSession(sessionId);
  // Token fallback (see header comment): no in-memory session, but the
  // client proves a wrong attempt with the chosen option key it was given
  // in the graded result. chosenKey is optional — in-memory sessions do
  // not need it.
  if (!session) {
    const token = verifySessionToken(sessionId);
    const q = getQuestionById(qid);
    const chosenKey = body.chosenKey;
    if (!token || !token.q.includes(qid) || !q || !chosenKey) {
      return NextResponse.json(
        { error: "অজানা বা মেয়াদোত্তীর্ণ সেশন" },
        { status: 400, headers: NO_STORE },
      );
    }
    const chosenIndex = optionIndexFromKey(sessionId, q, chosenKey);
    if (chosenIndex === null) {
      return NextResponse.json(
        { error: "এই প্রশ্নের উত্তর দেওয়া হয়নি" },
        { status: 403, headers: NO_STORE },
      );
    }
    const correctIndex = q.answer_index;
    if (chosenIndex === correctIndex) {
      return NextResponse.json(
        { error: "এই প্রশ্নের উত্তর সঠিক হয়েছে — AI ব্যাখ্যা শুধু ভুল উত্তরের জন্য" },
        { status: 400, headers: NO_STORE },
      );
    }
    if (!isConfigured()) {
      return NextResponse.json(
        { error: "AI ব্যাখ্যা এখনো সেট করা হয়নি" },
        { status: 503, headers: NO_STORE },
      );
    }
    const result = await askAI(buildPrompt({ q, chosenIndex, correctIndex }));
    if (!result.ok) {
      console.error(`[ai/explain] AI request failed with status ${result.status}${result.detail ? `: ${result.detail}` : ""}`);
      const message =
        result.status === 504
          ? "AI উত্তর দিতে বেশি সময় নিচ্ছে। একটু পরে আবার চেষ্টা করুন।"
          : `AI ব্যাখ্যা আনতে সমস্যা হয়েছে (${result.status})। একটু পরে আবার চেষ্টা করুন।`;
      return NextResponse.json(
        { error: message, upstreamStatus: result.status, detail: result.detail || undefined },
        { status: 502, headers: NO_STORE },
      );
    }
    return NextResponse.json(
      { explanation: result.text, provider: result.provider },
      { headers: NO_STORE },
    );
  }

  let chosenIndex = null;
  let correctIndex = null;

  if (session.type === "exam") {
    if (!session.submitted || !session.chosen) {
      return NextResponse.json(
        { error: "পরীক্ষা জমা দেওয়ার পরেই AI ব্যাখ্যা পাওয়া যাবে" },
        { status: 403, headers: NO_STORE },
      );
    }
    if (!session.questionIds.includes(qid)) {
      return NextResponse.json(
        { error: "এই প্রশ্নটি এই পরীক্ষায় ছিল না" },
        { status: 404, headers: NO_STORE },
      );
    }
    chosenIndex = session.chosen.get(qid);
    if (chosenIndex === null || chosenIndex === undefined) {
      return NextResponse.json(
        { error: "এই প্রশ্নের উত্তর দেওয়া হয়নি" },
        { status: 403, headers: NO_STORE },
      );
    }
    correctIndex = session.answerMap.get(qid);
  } else if (session.type === "quiz") {
    const prior = session.answered.get(qid);
    if (!prior) {
      return NextResponse.json(
        { error: "এই প্রশ্নের উত্তর দেওয়া হয়নি" },
        { status: 403, headers: NO_STORE },
      );
    }
    const q = getQuestionById(qid);
    if (!q || !session.answerMap.has(qid)) {
      return NextResponse.json(
        { error: "এই প্রশ্নটি এই সেশনে ছিল না" },
        { status: 404, headers: NO_STORE },
      );
    }
    chosenIndex = prior.chosenIndex;
    if (chosenIndex === null || chosenIndex === undefined) {
      return NextResponse.json(
        { error: "এই প্রশ্নের উত্তর দেওয়া হয়নি" },
        { status: 403, headers: NO_STORE },
      );
    }
    correctIndex = session.answerMap.get(qid);
  } else {
    return NextResponse.json(
      { error: "অজানা সেশন" },
      { status: 400, headers: NO_STORE },
    );
  }

  if (chosenIndex === correctIndex) {
    return NextResponse.json(
      { error: "এই প্রশ্নের উত্তর সঠিক হয়েছে — AI ব্যাখ্যা শুধু ভুল উত্তরের জন্য" },
      { status: 400, headers: NO_STORE },
    );
  }

  // Per-session rate limit (counted before the key check so a misconfigured
  // client cannot spin forever).
  session.explainCount = (session.explainCount || 0) + 1;
  if (session.explainCount > MAX_EXPLAIN_PER_SESSION) {
    return NextResponse.json(
      { error: "এই পরীক্ষায় AI ব্যাখ্যার সীমা শেষ হয়েছে" },
      { status: 429, headers: NO_STORE },
    );
  }

  if (!isConfigured()) {
    return NextResponse.json(
      { error: "AI ব্যাখ্যা এখনো সেট করা হয়নি" },
      { status: 503, headers: NO_STORE },
    );
  }

  const q = getQuestionById(qid);
  if (!q) {
    return NextResponse.json(
      { error: "প্রশ্ন পাওয়া যায়নি" },
      { status: 404, headers: NO_STORE },
    );
  }

  const result = await askAI(buildPrompt({ q, chosenIndex, correctIndex }));
  if (!result.ok) {
    // Include the upstream status (no key material) so a bad key /
    // disabled API can be diagnosed from the client error alone.
    console.error(`[ai/explain] AI request failed with status ${result.status}${result.detail ? `: ${result.detail}` : ""}`);
    const message =
      result.status === 504
        ? "AI উত্তর দিতে বেশি সময় নিচ্ছে। একটু পরে আবার চেষ্টা করুন।"
        : `AI ব্যাখ্যা আনতে সমস্যা হয়েছে (${result.status})। একটু পরে আবার চেষ্টা করুন।`;
    return NextResponse.json(
      { error: message, upstreamStatus: result.status, detail: result.detail || undefined },
      { status: 502, headers: NO_STORE },
    );
  }

  return NextResponse.json(
    { explanation: result.text, provider: result.provider },
    { headers: NO_STORE },
  );
}
