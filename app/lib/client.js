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
