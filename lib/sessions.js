// In-memory session store (exam + quiz). Sessions live only in this process;
// a restart invalidates them. A lazy TTL sweep runs on every access plus a
// periodic timer. Sessions are keyed by a random id the client holds.
//
// Exam session:  { type: "exam", set, subject, expiresAt, answerMap: Map<qid, answerIndex>, questionIds: [qid], submitted, chosen: Map<qid, chosenIndex|null>, submittedAt, explainCount }
// Quiz session:  { type: "quiz", set, subject, expiresAt, answerMap, questionIds, answered: Map<qid, { chosenKey, chosenIndex, correct }> }
//
// A submitted exam is NOT deleted: it is kept (with the user's chosen
// answers) for SUBMITTED_TTL_MS so the AI-explain route can verify, after
// grading, that a question was actually attempted and answered wrong.
// Submit rejects an already-submitted exam, so keeping it cannot re-grade.

import crypto from "crypto";

const sessions = new Map();

export const QUIZ_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
export const SUBMITTED_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours after submit
export const MAX_EXPLAIN_PER_SESSION = 20;

function isAlive(s, now) {
  if (s.submitted) {
    return (
      typeof s.submittedAt === "number" &&
      now - s.submittedAt < SUBMITTED_TTL_MS
    );
  }
  if (s.expiresAt != null && s.expiresAt <= now) return false;
  return true;
}

function sweep() {
  const now = Date.now();
  for (const [id, s] of sessions) {
    if (!isAlive(s, now)) sessions.delete(id);
  }
}

if (typeof setInterval === "function") {
  const timer = setInterval(sweep, 60 * 1000);
  if (timer.unref) timer.unref();
}

export function createSession({ id, type, set, subject = null, expiresAt, answerMap, questionIds }) {
  sweep();
  // Callers may supply the id (the signed session token) so the in-memory
  // session is keyed by the same id the client holds; otherwise a random id.
  const sessionId = id || crypto.randomBytes(16).toString("hex");
  const session = {
    type,
    set,
    subject,
    expiresAt,
    answerMap,
    questionIds,
    answered: new Map(),
    // Exam-submission record (filled in by markSubmitted).
    submitted: false,
    chosen: null,
    submittedAt: null,
    explainCount: 0,
    createdAt: Date.now(),
  };
  sessions.set(sessionId, session);
  return { id: sessionId, session };
}

/** Returns the session, or null if unknown/expired (expired ones are deleted). */
export function getSession(id) {
  if (!id || typeof id !== "string") return null;
  const s = sessions.get(id);
  if (!s) return null;
  if (!isAlive(s, Date.now())) {
    sessions.delete(id);
    return null;
  }
  return s;
}

export function deleteSession(id) {
  sessions.delete(id);
}

/**
 * Mark an exam submitted (one-shot: submit rejects it afterwards) while
 * keeping the chosen answers so /api/ai/explain can verify attempts.
 * `chosen` is a Map<questionId, chosenIndex|null>.
 */
export function markSubmitted(session, chosen) {
  session.submitted = true;
  session.chosen = chosen;
  session.submittedAt = Date.now();
}
