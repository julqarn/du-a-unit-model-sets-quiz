import { NextResponse } from "next/server";
import {
  getQuestionById,
  NO_STORE,
  optionIndexFromKey,
  optionKey,
} from "../../../../lib/serverQuestions";
import { createSession, getSession } from "../../../../lib/sessions";
import { isTokenExpired, verifySessionToken } from "../../../../lib/sessionToken";

export const runtime = "nodejs";

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const { sessionId, questionId: qid, optionKey: key } = body;

  if (!sessionId || typeof sessionId !== "string") {
    return NextResponse.json({ error: "sessionId is required" }, { status: 400, headers: NO_STORE });
  }
  if (!qid || typeof qid !== "string") {
    return NextResponse.json({ error: "questionId is required" }, { status: 400, headers: NO_STORE });
  }
  if (!key || typeof key !== "string") {
    return NextResponse.json({ error: "optionKey is required" }, { status: 400, headers: NO_STORE });
  }

  let session = getSession(sessionId);
  if (session && session.type !== "quiz") session = null;

  if (!session) {
    // Fallback: the in-memory session is gone (redeploy, or a different
    // serverless instance). The session id is a signed token carrying the
    // question ids, so grade this one answer from the question bank
    // instead of failing. Grading is deterministic per question, so
    // nothing is lost by not having the answered map.
    const token = verifySessionToken(sessionId);
    if (!token || token.t !== "quiz" || isTokenExpired(token) || !token.q.includes(qid)) {
      return NextResponse.json(
        { error: "unknown or expired sessionId" },
        { status: 400, headers: NO_STORE },
      );
    }
    const q = getQuestionById(qid);
    if (!q) {
      return NextResponse.json({ error: "question not found in this session" }, { status: 404, headers: NO_STORE });
    }
    const chosenIndex = optionIndexFromKey(sessionId, q, key);
    const correct = chosenIndex !== null && chosenIndex === q.answer_index;
    // Store the answer in-memory on this instance too, so a later reveal
    // / AI-explain for the same question takes the normal path here.
    const answerMap = new Map(token.q.map((id) => {
      const qq = getQuestionById(id);
      return [id, qq ? qq.answer_index : null];
    }));
    const stored = createSession({
      id: sessionId,
      type: "quiz",
      set: token.s,
      subject: token.sub,
      expiresAt: token.exp,
      answerMap,
      questionIds: token.q,
    }).session;
    stored.answered.set(qid, { chosenKey: key, chosenIndex, correct });
    return NextResponse.json(
      {
        correct,
        correctKey: optionKey(sessionId, qid, q.answer_index),
        solution: q.solution,
        chapter: q.chapter,
        topic: q.topic,
      },
      { headers: NO_STORE },
    );
  }

  const q = getQuestionById(qid);
  if (!q || !session.answerMap.has(qid)) {
    return NextResponse.json({ error: "question not found in this session" }, { status: 404, headers: NO_STORE });
  }

  // Idempotent: re-answering returns the same reveal.
  const prior = session.answered.get(qid);
  if (prior) {
    return NextResponse.json(
      {
        correct: prior.correct,
        correctKey: optionKey(sessionId, qid, session.answerMap.get(qid)),
        solution: q.solution,
        chapter: q.chapter,
        topic: q.topic,
      },
      { headers: NO_STORE },
    );
  }

  const chosenIndex = optionIndexFromKey(sessionId, q, key);
  const correct = chosenIndex !== null && chosenIndex === session.answerMap.get(qid);
  session.answered.set(qid, { chosenKey: key, chosenIndex, correct });

  return NextResponse.json(
    {
      correct,
      correctKey: optionKey(sessionId, qid, session.answerMap.get(qid)),
      solution: q.solution,
      chapter: q.chapter,
      topic: q.topic,
    },
    { headers: NO_STORE },
  );
}
