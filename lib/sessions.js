// In-memory session store (exam + quiz). Sessions live only in this process;
// a restart invalidates them. A lazy TTL sweep runs on every access plus a
// periodic timer. Sessions are keyed by a random id the client holds.
//
// Exam session:  { type: "exam", set, expiresAt, answerMap: Map<qid, answerIndex>, questionIds: [qid] }
// Quiz session:  { type: "quiz", set, subject, expiresAt, answerMap, questionIds, answered: Map<qid, { chosenKey, correct }> }

import crypto from "crypto";

const sessions = new Map();

export const QUIZ_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

function sweep() {
  const now = Date.now();
  for (const [id, s] of sessions) {
    // expiresAt === null means no expiry (untimed exam) — never swept.
    if (s.expiresAt != null && s.expiresAt <= now) sessions.delete(id);
  }
}

if (typeof setInterval === "function") {
  const timer = setInterval(sweep, 60 * 1000);
  if (timer.unref) timer.unref();
}

export function createSession({ type, set, subject = null, expiresAt, answerMap, questionIds }) {
  sweep();
  const id = crypto.randomBytes(16).toString("hex");
  const session = {
    type,
    set,
    subject,
    expiresAt,
    answerMap,
    questionIds,
    answered: new Map(),
    createdAt: Date.now(),
  };
  sessions.set(id, session);
  return { id, session };
}

/** Returns the session, or null if unknown/expired (expired ones are deleted). */
export function getSession(id) {
  if (!id || typeof id !== "string") return null;
  const s = sessions.get(id);
  if (!s) return null;
  if (s.expiresAt != null && s.expiresAt <= Date.now()) {
    sessions.delete(id);
    return null;
  }
  return s;
}

export function deleteSession(id) {
  sessions.delete(id);
}
