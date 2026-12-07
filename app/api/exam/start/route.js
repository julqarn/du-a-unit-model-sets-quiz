import { NextResponse } from "next/server";
import {
  getMaxSet,
  getSetQuestions,
  isValidSet,
  NO_STORE,
  publicQuestion,
  questionId,
} from "../../../../lib/serverQuestions";
import { createSession } from "../../../../lib/sessions";

export const runtime = "nodejs";

const MIN_DURATION = 5;
const MAX_DURATION = 300;

// durationMin: a whole number of minutes from 5 to 300, or null/0 for an
// untimed exam (no expiry). Anything else is rejected with a 400.
function parseDuration(value) {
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
