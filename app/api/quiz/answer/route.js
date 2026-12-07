import { NextResponse } from "next/server";
import {
  getQuestionById,
  NO_STORE,
  optionIndexFromKey,
  optionKey,
} from "../../../../lib/serverQuestions";
import { getSession } from "../../../../lib/sessions";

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

  const session = getSession(sessionId);
  if (!session || session.type !== "quiz") {
    return NextResponse.json(
      { error: "unknown or expired sessionId" },
      { status: 400, headers: NO_STORE },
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
