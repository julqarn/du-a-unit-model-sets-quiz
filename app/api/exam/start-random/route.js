import { NextResponse } from "next/server";
import {
  getSubjectQuestions,
  isValidSubject,
  NO_STORE,
  parseDuration,
  publicQuestion,
  questionId,
  sampleSubjectQuestions,
} from "../../../../lib/serverQuestions";
import { createSession } from "../../../../lib/sessions";
import { signSessionToken } from "../../../../lib/sessionToken";

export const runtime = "nodejs";

const MIN_COUNT = 5;
const MAX_COUNT = 100;

function parseCount(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < MIN_COUNT || n > MAX_COUNT) {
    return {
      ok: false,
      error: `count must be a whole number from ${MIN_COUNT} to ${MAX_COUNT}`,
    };
  }
  return { ok: true, count: n };
}

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const { subject, count, durationMin } = body;

  if (!isValidSubject(subject)) {
    return NextResponse.json(
      { error: "subject must be one of Physics, Chemistry, Mathematics, English" },
      { status: 400, headers: NO_STORE },
    );
  }
  const parsedCount = parseCount(count);
  if (!parsedCount.ok) {
    return NextResponse.json({ error: parsedCount.error }, { status: 400, headers: NO_STORE });
  }
  const parsed = parseDuration(durationMin);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400, headers: NO_STORE });
  }
  const duration = parsed.durationMin;
  const n = parsedCount.count;

  // Random sample without replacement from this subject's whole bank
  // (600 questions across all 40 sets) — never the same question twice.
  const poolSize = getSubjectQuestions(subject).length;
  if (n > poolSize) {
    return NextResponse.json(
      { error: `only ${poolSize} ${subject} questions are available` },
      { status: 400, headers: NO_STORE },
    );
  }
  const qs = sampleSubjectQuestions(subject, n);
  const answerMap = new Map(qs.map((q) => [questionId(q), q.answer_index]));
  const expiresAt = duration === null ? null : Date.now() + duration * 60 * 1000;
  const questionIds = qs.map((q) => questionId(q));
  // Signed token as the exam id — see /api/exam/start for why: grading
  // must survive a redeploy / instance switch wiping the in-memory session.
  const token = signSessionToken({ t: "exam", s: null, sub: subject, exp: expiresAt, q: questionIds });
  const { id: examId } = createSession({
    id: token,
    type: "exam",
    set: null,
    subject,
    expiresAt,
    answerMap,
    questionIds,
  });

  // Answer-free payload: no answer_index, no solution, no "correct" anywhere.
  // Graded by the shared /api/exam/submit route, exactly like a set exam.
  return NextResponse.json(
    {
      examId,
      durationMin: duration,
      expiresAt,
      subject,
      count: n,
      questions: qs.map((q) => publicQuestion(q, examId)),
    },
    { headers: NO_STORE },
  );
}
