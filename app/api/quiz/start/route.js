import { NextResponse } from "next/server";
import {
  getMaxSet,
  getSetQuestions,
  isValidSet,
  isValidSubject,
  NO_STORE,
  publicQuestion,
  questionId,
  shuffle,
} from "../../../../lib/serverQuestions";
import { createSession, QUIZ_TTL_MS } from "../../../../lib/sessions";
import { signSessionToken } from "../../../../lib/sessionToken";

export const runtime = "nodejs";

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const { set, subject, shuffle: doShuffle } = body;

  if (!isValidSet(set)) {
    return NextResponse.json({ error: `set must be an integer 1-${getMaxSet()}` }, { status: 400, headers: NO_STORE });
  }
  if (subject !== undefined && subject !== null && !isValidSubject(subject)) {
    return NextResponse.json(
      { error: "subject must be one of Physics, Chemistry, Mathematics, English" },
      { status: 400, headers: NO_STORE },
    );
  }

  let qs = getSetQuestions(Number(set));
  if (subject) qs = qs.filter((q) => q.subject === subject);
  if (doShuffle) qs = shuffle(qs);

  const answerMap = new Map(qs.map((q) => [questionId(q), q.answer_index]));
  const expiresAt = Date.now() + QUIZ_TTL_MS;
  const questionIds = qs.map((q) => questionId(q));
  // Signed token as the session id — see /api/exam/start for why: grading
  // must survive a redeploy / instance switch wiping the in-memory session.
  const token = signSessionToken({ t: "quiz", s: Number(set), sub: subject || null, exp: expiresAt, q: questionIds });
  const { id: sessionId } = createSession({
    id: token,
    type: "quiz",
    set: Number(set),
    subject: subject || null,
    expiresAt,
    answerMap,
    questionIds,
  });

  return NextResponse.json(
    {
      sessionId,
      questions: qs.map((q) => publicQuestion(q, sessionId)),
    },
    { headers: NO_STORE },
  );
}
