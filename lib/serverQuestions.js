// Server-only question data + answer protection.
//
// data/questions.json is imported ONLY here. Nothing in this module is ever
// imported by client code. Answers and solutions leave the server only
// through the graded endpoints (exam submit, quiz answer, question reveal
// after an answer) — never in a start payload.
//
// Opaque option keys: key = HMAC-SHA256(secret, sessionId + ":" + questionId
// + ":" + optionIndex), hex truncated to 16 chars. The client only ever sees
// keys, never option indices, so it cannot infer the correct option.

import crypto from "crypto";
import questions from "../data/questions.json";

const SECRET = process.env.QUIZ_HMAC_SECRET || "dev-only-quiz-secret-change-me";

export const NO_STORE = { "Cache-Control": "no-store" };

export const SUBJECTS = ["Physics", "Chemistry", "Mathematics", "English"];
export const SUBJECT_SLUGS = {
  Physics: "physics",
  Chemistry: "chemistry",
  Mathematics: "mathematics",
  English: "english",
};
export const SLUG_TO_SUBJECT = Object.fromEntries(
  Object.entries(SUBJECT_SLUGS).map(([subject, slug]) => [slug, subject]),
);

export function questionId(q) {
  return `s${q.set}-${SUBJECT_SLUGS[q.subject]}-${q.qno}`;
}

export function getSetNumbers() {
  return [...new Set(questions.map((q) => q.set))].sort((a, b) => a - b);
}

/** Highest set number in the data (40 for the 40-set bank). */
export function getMaxSet() {
  const sets = getSetNumbers();
  return sets.length ? sets[sets.length - 1] : 0;
}

export function getQuestionById(id) {
  return questions.find((q) => questionId(q) === id) || null;
}

export function getSetQuestions(set) {
  return questions
    .filter((q) => q.set === set)
    .sort((a, b) => {
      const sa = SUBJECTS.indexOf(a.subject) - SUBJECTS.indexOf(b.subject);
      return sa !== 0 ? sa : a.qno - b.qno;
    });
}

/** All questions of one subject, across every set (600 per subject). */
export function getSubjectQuestions(subject) {
  return questions.filter((q) => q.subject === subject);
}

/** Random sample of `count` unique questions of one subject, from all sets. */
export function sampleSubjectQuestions(subject, count) {
  return shuffle(getSubjectQuestions(subject)).slice(0, count);
}

const MIN_DURATION = 5;
const MAX_DURATION = 300;

// durationMin: a whole number of minutes from 5 to 300, or null/0 for an
// untimed exam (no expiry). Anything else is rejected with a 400.
export function parseDuration(value) {
  if (value === null || value === undefined || value === 0 || value === "0") {
    return { ok: true, durationMin: null };
  }
  const n = Number(value);
  if (!Number.isInteger(n) || n < MIN_DURATION || n > MAX_DURATION) {
    return {
      ok: false,
      error: `durationMin must be a whole number of minutes from ${MIN_DURATION} to ${MAX_DURATION}, or null for no timer`,
    };
  }
  return { ok: true, durationMin: n };
}

export function optionKey(sessionId, qid, optionIndex) {
  return crypto
    .createHmac("sha256", SECRET)
    .update(`${sessionId}:${qid}:${optionIndex}`)
    .digest("hex")
    .slice(0, 16);
}

export function optionIndexFromKey(sessionId, q, key) {
  if (!key || typeof key !== "string") return null;
  for (let i = 0; i < q.options.length; i += 1) {
    if (optionKey(sessionId, questionId(q), i) === key) return i;
  }
  return null;
}

/** Answer-free public view of one question for a given session. */
export function publicQuestion(q, sessionId) {
  const qid = questionId(q);
  const out = {
    id: qid,
    set: q.set,
    subject: q.subject,
    qno: q.qno,
    question: q.question,
    options: q.options.map((text, i) => ({
      key: optionKey(sessionId, qid, i),
      text,
    })),
  };
  if (q.passage) out.passage = q.passage;
  return out;
}

export function shuffle(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function getMeta() {
  const sets = [];
  for (const set of getSetNumbers()) {
    const qs = getSetQuestions(set);
    const subjects = {};
    const difficulty = { easy: 0, medium: 0, hard: 0 };
    let conceptual = 0;
    for (const q of qs) {
      subjects[q.subject] = (subjects[q.subject] || 0) + 1;
      if (difficulty[q.difficulty] !== undefined) difficulty[q.difficulty] += 1;
      if (q.conceptual) conceptual += 1;
    }
    sets.push({ set, subjects, difficulty, conceptual });
  }
  return { total: questions.length, sets };
}

export function isValidSet(value) {
  const n = Number(value);
  return Number.isInteger(n) && getSetNumbers().includes(n);
}

export function isValidSubject(value) {
  return typeof value === "string" && SUBJECTS.includes(value);
}
