import { NextResponse } from "next/server";
import {
  getQuestionById,
  NO_STORE,
  optionIndexFromKey,
  optionKey,
  publicQuestion,
} from "../../../../lib/serverQuestions";
import { getSession } from "../../../../lib/sessions";
import { verifySessionToken } from "../../../../lib/sessionToken";

export const runtime = "nodejs";

export async function GET(request, { params }) {
  const { id } = await params;
  const { searchParams } = new URL(request.url);
  const sessionId = searchParams.get("sessionId");
  const reveal = searchParams.get("reveal") === "1";

  const q = getQuestionById(id);
  if (!q) {
    return NextResponse.json({ error: "question not found" }, { status: 404, headers: NO_STORE });
  }

  if (!reveal) {
    // Answer-free view. sessionId (if given) binds the option keys to that
    // session; without one, keys are bound to the question id itself.
    return NextResponse.json(publicQuestion(q, sessionId || id), { headers: NO_STORE });
  }

  // Reveal: solution only if this question was already answered in the session.
  if (!sessionId) {
    return NextResponse.json(
      { error: "sessionId is required to reveal a solution" },
      { status: 400, headers: NO_STORE },
    );
  }
  const session = getSession(sessionId);
  if (!session) {
    // Fallback: in-memory session gone, but the session id is a signed
    // token. A chosenKey proving an attempt at this question is enough
    // to reveal its solution — same proof as the AI-explain fallback.
    const token = verifySessionToken(sessionId);
    const chosenKey = searchParams.get("chosenKey");
    if (!token || !token.q.includes(id) || !chosenKey) {
      return NextResponse.json(
        { error: "unknown or expired sessionId" },
        { status: 400, headers: NO_STORE },
      );
    }
    if (optionIndexFromKey(sessionId, q, chosenKey) === null) {
      return NextResponse.json(
        { error: "question has not been answered in this session" },
        { status: 403, headers: NO_STORE },
      );
    }
    return NextResponse.json(
      {
        ...publicQuestion(q, sessionId),
        correctKey: optionKey(sessionId, id, q.answer_index),
        solution: q.solution,
      },
      { headers: NO_STORE },
    );
  }
  if (!session.answered.has(id)) {
    return NextResponse.json(
      { error: "question has not been answered in this session" },
      { status: 403, headers: NO_STORE },
    );
  }

  return NextResponse.json(
    {
      ...publicQuestion(q, sessionId),
      correctKey: optionKey(sessionId, id, session.answerMap.get(id)),
      solution: q.solution,
    },
    { headers: NO_STORE },
  );
}
