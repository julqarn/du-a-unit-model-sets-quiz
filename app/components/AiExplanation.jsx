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
const BN_DIGITS = { "১": "1", "২": "2", "৩": "3" };

// Short labels for the model's fixed section headings (older outputs used
// longer variants — normalize them so the card stays tidy).
const SHORT_TITLES = {
  "কেন সঠিক উত্তরটি সঠিক": "কেন সঠিক",
  "শিক্ষার্থীর উত্তরটি কেন ভুল": "তোমার উত্তর কেন ভুল",
  "এই টপিকের মূল নিয়ম": "মূল নিয়ম",
  "এই টপিকের মূল নিয়ম/সূত্রটি": "মূল নিয়ম",
};

/**
 * Parse the model's 3-section format ("১. কেন সঠিক: ...") into labelled
 * blocks. Stray markdown ** from older outputs is stripped. Returns null
 * when no numbered heading is found, so the caller falls back to plain
 * paragraphs.
 */
function parseSections(text) {
  const clean = String(text || "").replace(/\*\*/g, "");
  const lines = clean
    .split(/\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const sections = [];
  let current = null;
  for (const line of lines) {
    const m = line.match(/^([১২৩123])[।.]\s*([^:：]+?)\s*[：:]\s*(.*)$/);
    const num = m ? BN_DIGITS[m[1]] || m[1] : null;
    if (m && ["1", "2", "3"].includes(num)) {
      const title = (SHORT_TITLES[m[2].trim()] || m[2].trim()).replace(/[:：]$/, "");
      current = { title, body: m[3].trim() };
      sections.push(current);
    } else if (current) {
      current.body = current.body ? `${current.body} ${line}` : line;
    } else {
      sections.push({ title: "", body: line });
    }
  }
  if (!sections.some((s) => s.title)) return null;
  return sections.filter((s) => s.body);
}

export default function AiExplanation({ sessionId, questionId, chosenKey }) {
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
      // chosenKey is the proof of a wrong attempt: if the server's
      // in-memory session is gone (redeploy / another instance), it uses
      // the signed session token + this key to verify the attempt instead.
      const data = await api("/api/ai/explain", { sessionId, questionId, chosenKey });
      setExplanation(data.explanation || "");
      setState("done");
    } catch (e) {
      setError(e.message);
      setState("error");
    }
  };

  if (state === "done") {
    const sections = parseSections(explanation);
    if (sections) {
      return (
        <div className="ai-box">
          <p className="ai-title">AI ব্যাখ্যা</p>
          {sections.map((s, i) => (
            <div key={i} className="ai-section">
              {s.title ? <p className="ai-sec-title">{s.title}</p> : null}
              <p className="ai-text">
                <FormattedText text={s.body} />
              </p>
            </div>
          ))}
        </div>
      );
    }
    const paragraphs = explanation
      .replace(/\*\*/g, "")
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
