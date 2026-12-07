// Client-side helpers: Bengali digits, API calls, attempt history (localStorage).

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";

export function toBn(n) {
  return String(n).replace(/\d/g, (d) => BN_DIGITS[Number(d)]);
}

export function fmtClock(totalSeconds) {
  const s = Math.max(0, totalSeconds);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${toBn(String(m).padStart(2, "0"))}:${toBn(String(r).padStart(2, "0"))}`;
}

export const SUBJECT_BN = {
  Physics: "পদার্থবিজ্ঞান",
  Chemistry: "রসায়ন",
  Mathematics: "গণিত",
  English: "ইংরেজি",
};

export const SUBJECTS = ["Physics", "Chemistry", "Mathematics", "English"];

export const OPTION_LETTERS = ["ক", "খ", "গ", "ঘ"];

export function subjectBn(subject) {
  return SUBJECT_BN[subject] || subject;
}

export async function api(path, body) {
  let res;
  try {
    res = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error("নেটওয়ার্ক সমস্যা হয়েছে। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।");
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    // fall through to generic error
  }
  if (!res.ok) {
    throw new Error(
      (data && data.error) ||
        "সার্ভার থেকে উত্তর পাওয়া যায়নি। আবার চেষ্টা করুন।"
    );
  }
  return data;
}

// ---- attempt history (localStorage) ----

const HISTORY_KEY = "du-model-sets-history-v1";

export function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveAttempt(attempt) {
  try {
    const arr = loadHistory();
    arr.push({ ...attempt, date: new Date().toISOString() });
    localStorage.setItem(HISTORY_KEY, JSON.stringify(arr.slice(-100)));
  } catch {
    // storage unavailable — history is best-effort
  }
}

export function bestExamScore(history, set) {
  const exams = history.filter((h) => h.set === set && h.mode === "exam");
  if (exams.length === 0) return null;
  return Math.max(...exams.map((h) => h.score));
}

export function lastAttempt(history, set) {
  const mine = history.filter((h) => h.set === set);
  return mine.length ? mine[mine.length - 1] : null;
}

// ---- custom-exam history (kept separate from set exams) ----

export function bestCustomScore(history, subject) {
  const mine = history.filter(
    (h) => h.kind === "custom" && h.mode === "exam" && h.subject === subject,
  );
  if (mine.length === 0) return null;
  return Math.max(...mine.map((h) => h.score));
}

export function lastCustomAttempt(history, subject) {
  const mine = history.filter(
    (h) => h.kind === "custom" && h.subject === subject,
  );
  return mine.length ? mine[mine.length - 1] : null;
}

export function formatDateBn(iso) {
  try {
    const d = new Date(iso);
    return `${toBn(d.getDate())}/${toBn(d.getMonth() + 1)}/${toBn(d.getFullYear())}`;
  } catch {
    return "";
  }
}

// ---- AI status (memoized: one GET per page load) ----

let aiStatusPromise = null;

export function getAiStatus() {
  if (!aiStatusPromise) {
    aiStatusPromise = api("/api/ai/explain")
      .then((d) => ({ configured: Boolean(d.configured) }))
      .catch(() => ({ configured: false }));
  }
  return aiStatusPromise;
}

// ---- weak-topic analysis (computed locally from history) ----
//
// Attempts saved after the AI update carry `details`: one entry per
// attempted question { id, subject, chapter, topic, correct }. Older
// attempts without details are skipped. Grouping is per subject+chapter;
// a chapter needs at least MIN_TOPIC_ATTEMPTS attempts to be ranked, so a
// couple of unlucky guesses cannot crown a "weak topic".

export const MIN_TOPIC_ATTEMPTS = 10;

export function computeSubjectAccuracy(history) {
  const bySubject = {};
  for (const h of history || []) {
    for (const d of h.details || []) {
      if (!d.subject) continue;
      const s = (bySubject[d.subject] =
        bySubject[d.subject] || { subject: d.subject, attempted: 0, correct: 0 });
      s.attempted += 1;
      if (d.correct) s.correct += 1;
    }
  }
  return Object.values(bySubject)
    .map((s) => ({
      ...s,
      accuracy: s.attempted ? Math.round((s.correct / s.attempted) * 100) : 0,
    }))
    .sort((a, b) => a.accuracy - b.accuracy || b.attempted - a.attempted);
}

/**
 * Weakest chapters, weakest first. Each entry:
 * { subject, chapter, attempted, correct, accuracy }.
 * Returns [] when no chapter has enough data yet.
 */
export function computeWeakTopics(history, limit = 5) {
  const byKey = {};
  for (const h of history || []) {
    for (const d of h.details || []) {
      if (!d.subject || !d.chapter) continue;
      const key = `${d.subject}|||${d.chapter}`;
      const row = (byKey[key] =
        byKey[key] || {
          subject: d.subject,
          chapter: d.chapter,
          attempted: 0,
          correct: 0,
        });
      row.attempted += 1;
      if (d.correct) row.correct += 1;
    }
  }
  return Object.values(byKey)
    .filter((r) => r.attempted >= MIN_TOPIC_ATTEMPTS)
    .map((r) => ({
      ...r,
      accuracy: Math.round((r.correct / r.attempted) * 100),
    }))
    .sort((a, b) => a.accuracy - b.accuracy || b.attempted - a.attempted)
    .slice(0, limit);
}

/** Total attempted questions that carry per-question details. */
export function detailedAttemptCount(history) {
  let n = 0;
  for (const h of history || []) n += (h.details || []).length;
  return n;
}
