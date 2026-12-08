// Signed stateless session token — the fix for exams dying on redeploy.
//
// Problem: exam/quiz sessions lived only in an in-memory Map (lib/sessions.js).
// On Vercel each serverless instance has its own Map, and every redeploy
// wipes it, so a submit after a redeploy (or on a different instance) fails
// with "unknown or expired examId" — the 400 Junayed hit on 2026-12-07.
//
// Fix: the id returned by the start routes is now a signed token carrying
// everything grading needs — session type, set/subject, expiry and the
// question ids. The server can re-derive the answers from the question ids
// (getQuestionById(qid).answer_index), so no session store is needed to
// grade. The in-memory session is still created as well, so the warm path
// (double-submit block, submitted-answer record for AI explain) behaves
// exactly as before; the token is only a fallback when the in-memory
// session is gone.
//
// Security: the token is HMAC-SHA256 signed with the same QUIZ_HMAC_SECRET
// used for option keys, so a client cannot forge or alter a token (e.g.
// swap in easier question ids or extend the expiry) — tampering fails
// verification. The token contains only question ids, never answers or
// solutions. The one thing a stateless token cannot do is a one-shot
// submit: in the fallback path a re-submit with corrected answers would
// re-grade, because no store exists to remember the first submit. That is
// accepted here — this is a self-practice tool, and losing the whole exam
// on a redeploy is the worse failure. The warm path still blocks
// double-submit as before.

import crypto from "crypto";

const SECRET = process.env.QUIZ_HMAC_SECRET || "dev-only-quiz-secret-change-me";

function b64urlEncode(str) {
  return Buffer.from(str, "utf8").toString("base64url");
}

function b64urlDecode(str) {
  return Buffer.from(str, "base64url").toString("utf8");
}

/**
 * Sign a session payload into an opaque token string.
 * payload: { t: "exam" | "quiz", s: set number | null, sub: subject | null,
 *            exp: expiresAt ms | null, q: [questionId, ...] }
 */
export function signSessionToken(payload) {
  const body = b64urlEncode(JSON.stringify(payload));
  const sig = crypto.createHmac("sha256", SECRET).update(body).digest("hex");
  return `${body}.${sig}`;
}

/**
 * Verify a token. Returns the payload, or null when the token is malformed,
 * has a bad signature, or is not a session token at all.
 * Expiry is NOT checked here — callers decide (submit enforces it, AI
 * explain deliberately does not, so explanations still work after a long
 * exam whose token has expired).
 */
export function verifySessionToken(token) {
  if (!token || typeof token !== "string") return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  let expected;
  try {
    expected = crypto.createHmac("sha256", SECRET).update(body).digest("hex");
  } catch {
    return null;
  }
  // Constant-time compare so a forged signature cannot be probed byte-wise.
  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  let payload;
  try {
    payload = JSON.parse(b64urlDecode(body));
  } catch {
    return null;
  }
  if (!payload || typeof payload !== "object") return null;
  if (payload.t !== "exam" && payload.t !== "quiz") return null;
  if (!Array.isArray(payload.q) || payload.q.length === 0) return null;
  if (payload.q.some((id) => typeof id !== "string")) return null;
  if (payload.exp !== null && payload.exp !== undefined && typeof payload.exp !== "number") return null;
  return payload;
}

/** True when the token's expiry has passed (null expiry never expires). */
export function isTokenExpired(payload) {
  return typeof payload.exp === "number" && Date.now() > payload.exp;
}
