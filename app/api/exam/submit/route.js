import { NextResponse } from "next/server";
import {
  getQuestionById,
  NO_STORE,
  optionIndexFromKey,
  optionKey,
} from "../../../../lib/serverQuestions";
import { getSession, markSubmitted } from "../../../../lib/sessions";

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

  const session = getSession(examId);
  if (!session || session.type !== "exam") {
    return NextResponse.json(
      { error: "unknown or expired examId" },
      { status: 400, headers: NO_STORE },
    );
  }
  if (session.submitted) {
    return NextResponse.json(
      { error: "this exam was already submitted" },
      { status: 400, headers: NO_STORE },
    );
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
  // it afterwards.
  markSubmitted(session, chosen);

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
