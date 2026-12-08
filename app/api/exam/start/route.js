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
import { signSessionToken } from "../../../../lib/sessionToken";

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
  const questionIds = qs.map((q) => questionId(q));
  // The exam id IS a signed token carrying the question ids, so grading
  // still works after a redeploy / on another instance wipes the in-memory
  // session. The in-memory session is still stored under the same id, so
  // the warm path (double-submit block, AI explain record) is unchanged.
  const token = signSessionToken({ t: "exam", s: Number(set), sub: null, exp: expiresAt, q: questionIds });
  const { id: examId } = createSession({
    id: token,
    type: "exam",
    set: Number(set),
    expiresAt,
    answerMap,
    questionIds,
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
