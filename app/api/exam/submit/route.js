import { NextResponse } from "next/server";
import {
  getQuestionById,
  NO_STORE,
  optionIndexFromKey,
  optionKey,
} from "../../../../lib/serverQuestions";
import { createSession, getSession, markSubmitted } from "../../../../lib/sessions";
import { isTokenExpired, verifySessionToken } from "../../../../lib/sessionToken";

export const runtime = "nodejs";

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const { examId, answers } = body;

  if (!examId || typeof examId !== "string") {
    return NextResponse.json({ error: "examId is required" }, { status: 400, headers: NO_STORE });
  }
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
    return NextResponse.json(
      { error: "answers must be an object { questionId: optionKey }" },
      { status: 400, headers: NO_STORE },
    );
  }

  let session = getSession(examId);
  if (session && session.type !== "exam") session = null;

  if (session) {
    if (session.submitted) {
      return NextResponse.json(
        { error: "this exam was already submitted" },
        { status: 400, headers: NO_STORE },
      );
    }
  } else {
    // Fallback: the in-memory session is gone (redeploy, or a different
    // serverless instance). The exam id is a signed token carrying the
    // question ids, so grade from it instead of losing the whole exam.
    // Answers are re-derived from the question bank, never trusted from
    // the client. One-shot submit cannot be enforced in this path — a
    // re-submit would re-grade — which is accepted for a self-practice
    // tool; the warm path above still blocks double-submit.
    const token = verifySessionToken(examId);
    if (!token || token.t !== "exam") {
      return NextResponse.json(
        { error: "unknown or expired examId" },
        { status: 400, headers: NO_STORE },
      );
    }
    if (isTokenExpired(token)) {
      return NextResponse.json(
        { error: "unknown or expired examId" },
        { status: 400, headers: NO_STORE },
      );
    }
    const answerMap = new Map();
    for (const qid of token.q) {
      const q = getQuestionById(qid);
      if (!q) {
        return NextResponse.json(
          { error: "unknown or expired examId" },
          { status: 400, headers: NO_STORE },
        );
      }
      answerMap.set(qid, q.answer_index);
    }
    session = {
      type: "exam",
      set: token.s,
      subject: token.sub,
      expiresAt: token.exp,
      answerMap,
      questionIds: token.q,
      submitted: false,
      chosen: null,
      submittedAt: null,
      fromToken: true,
    };
  }

  let score = 0;
  const perSubject = {};
  const results = [];
  const chosen = new Map();

  for (const qid of session.questionIds) {
    const q = getQuestionById(qid);
    const chosenKey = answers[qid] ?? null;
    const chosenIndex = chosenKey ? optionIndexFromKey(examId, q, chosenKey) : null;
    chosen.set(qid, chosenIndex);
    const correctIndex = session.answerMap.get(qid);
    const correct = chosenIndex !== null && chosenIndex === correctIndex;
    if (correct) score += 1;

    perSubject[q.subject] = perSubject[q.subject] || { correct: 0, total: 0 };
    perSubject[q.subject].total += 1;
    if (correct) perSubject[q.subject].correct += 1;

    results.push({
      id: qid,
      subject: q.subject,
      chapter: q.chapter,
      topic: q.topic,
      qno: q.qno,
      chosenKey: chosenKey || null,
      correctKey: optionKey(examId, qid, correctIndex),
      correct,
      solution: q.solution,
    });
  }

  // One-shot: an exam cannot be submitted twice. The session is kept (not
  // deleted) with the chosen answers for SUBMITTED_TTL_MS so
  // /api/ai/explain can verify attempts after grading; the sweep removes
  // it afterwards. In the token-fallback path there was no session to
  // mark, so store one now — later AI-explain calls on this instance then
  // take the normal path.
  if (session.fromToken) {
    const stored = createSession({
      id: examId,
      type: "exam",
      set: session.set,
      subject: session.subject,
      expiresAt: session.expiresAt,
      answerMap: session.answerMap,
      questionIds: session.questionIds,
    }).session;
    markSubmitted(stored, chosen);
  } else {
    markSubmitted(session, chosen);
  }

  return NextResponse.json(
    {
      score,
      total: session.questionIds.length,
      perSubject,
      results,
    },
    { headers: NO_STORE },
  );
}
