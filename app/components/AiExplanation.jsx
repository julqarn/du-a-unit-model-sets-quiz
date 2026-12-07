"use client";

import { useEffect, useState } from "react";
import FormattedText from "./FormattedText";
import { api, getAiStatus } from "../lib/client";

/**
 * AI explanation for one wrongly answered question.
 *
 * Props: { sessionId, questionId } — sessionId is the examId for exams or
 * the quiz sessionId for practice. The server verifies from its session
 * store that this question was actually answered wrong in that session;
 * unattempted / correctly answered questions are never explained.
 *
 * Rendered only for wrong answers. When the Gemini key is not configured
 * the button shows that AI is not set up yet instead of failing.
 */
export default function AiExplanation({ sessionId, questionId }) {
  const [configured, setConfigured] = useState(null); // null = unknown yet
  const [state, setState] = useState("idle"); // idle | loading | done | error
  const [explanation, setExplanation] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    getAiStatus().then((s) => {
      if (alive) setConfigured(s.configured);
    });
    return () => {
      alive = false;
    };
  }, []);

  const ask = async () => {
    setState("loading");
    setError("");
    try {
      const data = await api("/api/ai/explain", { sessionId, questionId });
      setExplanation(data.explanation || "");
      setState("done");
    } catch (e) {
      setError(e.message);
      setState("error");
    }
  };

  if (state === "done") {
    const paragraphs = explanation
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);
    return (
      <div className="ai-box">
        <p className="ai-title">AI ব্যাখ্যা</p>
        {paragraphs.map((p, i) => (
          <p key={i} className="ai-text">
            <FormattedText text={p} />
          </p>
        ))}
      </div>
    );
  }

  return (
    <div className="ai-row">
      <button
        type="button"
        className="btn btn-ai"
        onClick={ask}
        disabled={state === "loading" || configured === false}
      >
        {state === "loading"
          ? "AI ব্যাখ্যা লিখছে…"
          : configured === false
            ? "AI এখনো সেট করা হয়নি"
            : "AI দিয়ে বুঝিয়ে নিন"}
      </button>
      {state === "error" ? (
        <span className="ai-error" role="alert">
          {error}{" "}
          <button type="button" className="link-btn" onClick={ask}>
            আবার চেষ্টা করুন
          </button>
        </span>
      ) : null}
    </div>
  );
}
