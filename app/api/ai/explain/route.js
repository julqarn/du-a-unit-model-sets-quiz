import { NextResponse } from "next/server";
import { getQuestionById, NO_STORE } from "../../../../lib/serverQuestions";
import { getSession, MAX_EXPLAIN_PER_SESSION } from "../../../../lib/sessions";

export const runtime = "nodejs";

// The versioned Flash names keep being retired by the API (2.5-flash and
// 2.0-flash both 404 now; 3.8-flash hangs/503s under load), so try the
// lightweight model first (fastest, highest free-tier capacity), then the
// rolling alias, then the newest versioned name. One attempt per model so a
// slow model cannot make the user wait over a minute.
const GEMINI_MODELS = ["gemini-2.5-flash-lite", "gemini-flash-latest", "gemini-3.8-flash"];
const EXPLAIN_TIMEOUT_MS = 15000;

// English questions use A B C D labels; PCM use ক খ গ ঘ.
const BN_LETTERS = ["ক", "খ", "গ", "ঘ"];
const EN_LETTERS = ["A", "B", "C", "D"];
const SUBJECT_BN = {
  Physics: "পদার্থবিজ্ঞান",
  Chemistry: "রসায়ন",
  Mathematics: "গণিত",
  English: "ইংরেজি",
};

function isConfigured() {
  return Boolean(process.env.GEMINI_API_KEY);
}

/** GET /api/ai/explain — { configured: boolean } (no key material ever leaves the server). */
export async function GET() {
  return NextResponse.json({ configured: isConfigured() }, { headers: NO_STORE });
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
    "তুমি ঢাকা বিশ্ববিদ্যালয় A ইউনিট (বিজ্ঞান) ভর্তি পরীক্ষার একজন শিক্ষক। নিচের MCQ প্রশ্নটি একজন শিক্ষার্থী ভুল উত্তর দিয়েছে। সহজ বাংলায়, সংক্ষেপে (১৫০-২৫০ শব্দ) ব্যাখ্যা করো।",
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
    "ব্যাখ্যায় এই তিনটি অংশ থাকতে হবে:",
    "১. কেন সঠিক উত্তরটি সঠিক — মূল ধারণা বা সূত্রসহ।",
    "২. শিক্ষার্থীর উত্তরটি কেন ভুল — কোন ভুল ধারণা থেকে এমন উত্তর আসে।",
    "৩. এই টপিকের মূল নিয়ম/সূত্রটি এক লাইনে।",
    "গাণিতিক প্রশ্ন হলে ধাপে ধাপে ছোট হিসাব দেখাও। বাড়তি ভূমিকা বা উপসংহার লিখো না, শুধু ব্যাখ্যাটাই লিখো।",
  ].join("\n");
}

async function callGeminiOnce(model, prompt, key) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EXPLAIN_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": key,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.3, maxOutputTokens: 1000 },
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
    if (last.ok) return last;
    // Any failure moves to the next model; the last error is reported.
  }
  return last;
}

/**
 * POST /api/ai/explain — body { sessionId | examId, questionId }
 *
 * The question must have been answered WRONG in that session: for exams the
 * session must be submitted and the chosen answer recorded; for practice
 * the question must be in the session's answered map with correct === false.
 * Unattempted questions (403) and correctly answered questions (400) are
 * never explained, so the correct answer can never be extracted for a
 * question the user has not attempted.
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
  if (!session) {
    return NextResponse.json(
      { error: "অজানা বা মেয়াদোত্তীর্ণ সেশন" },
      { status: 400, headers: NO_STORE },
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

  const result = await askGemini(buildPrompt({ q, chosenIndex, correctIndex }));
  if (!result.ok) {
    // Include the upstream Gemini status (no key material) so a bad key /
    // disabled API can be diagnosed from the client error alone.
    console.error(`[ai/explain] Gemini request failed with status ${result.status}${result.detail ? `: ${result.detail}` : ""}`);
    const message =
      result.status === 504
        ? "AI উত্তর দিতে বেশি সময় নিচ্ছে। একটু পরে আবার চেষ্টা করুন।"
        : `AI ব্যাখ্যা আনতে সমস্যা হয়েছে (Gemini ${result.status})। একটু পরে আবার চেষ্টা করুন।`;
    return NextResponse.json(
      { error: message, upstreamStatus: result.status, detail: result.detail || undefined },
      { status: 502, headers: NO_STORE },
    );
  }

  return NextResponse.json({ explanation: result.text }, { headers: NO_STORE });
}
