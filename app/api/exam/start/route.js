import { NextResponse } from "next/server";
import {
  getMaxSet,
  getSetQuestions,
  isValidSet,
  NO_STORE,
  parseDuration,
  publicQuestion,
  questionId,
} from "../../../../lib/serverQuestions";
import { createSession } from "../../../../lib/sessions";

export const runtime = "nodejs";

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const { set, durationMin } = body;

  if (!isValidSet(set)) {
    return NextResponse.json({ error: `set must be an integer 1-${getMaxSet()}` }, { status: 400, headers: NO_STORE });
  }
  const parsed = parseDuration(durationMin);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400, headers: NO_STORE });
  }
  const duration = parsed.durationMin;

  const qs = getSetQuestions(Number(set));
  const answerMap = new Map(qs.map((q) => [questionId(q), q.answer_index]));
  const expiresAt = duration === null ? null : Date.now() + duration * 60 * 1000;
  const { id: examId } = createSession({
    type: "exam",
    set: Number(set),
    expiresAt,
    answerMap,
    questionIds: qs.map((q) => questionId(q)),
  });

  // Answer-free payload: no answer_index, no solution, no "correct" anywhere.
  return NextResponse.json(
    {
      examId,
      durationMin: duration,
      expiresAt,
      questions: qs.map((q) => publicQuestion(q, examId)),
    },
    { headers: NO_STORE },
  );
}
