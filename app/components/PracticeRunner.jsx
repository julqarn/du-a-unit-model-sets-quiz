"use client";

import { useEffect, useRef, useState } from "react";
import QuestionView from "./QuestionView";
import FormattedText from "./FormattedText";
import AiExplanation from "./AiExplanation";
import {
  api,
  saveAttempt,
  subjectBn,
  toBn,
  SUBJECTS,
} from "../lib/client";

export default function PracticeRunner({ set, onExit }) {
  const [stage, setStage] = useState("setup"); // setup | running | done
  const [subject, setSubject] = useState(""); // "" = all subjects
  const [shuffle, setShuffle] = useState(false);
  const [sessionId, setSessionId] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [idx, setIdx] = useState(0);
  // qid -> { chosenKey, correct, correctKey, solution, subject, chapter, topic }
  const [feedback, setFeedback] = useState({});
  const [answering, setAnswering] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  // Auto-advance timer after answering: correct -> quick, wrong -> longer
  // so the solution can be read. Cleared on any manual navigation.
  const autoTimer = useRef(null);
  const [autoNext, setAutoNext] = useState(false);

  const stopAutoNext = () => {
    if (autoTimer.current) {
      clearTimeout(autoTimer.current);
      autoTimer.current = null;
    }
    setAutoNext(false);
  };

  useEffect(() => () => stopAutoNext(), []);

  const startPractice = async () => {
    setStarting(true);
    setError("");
    try {
      const body = { set, shuffle };
      if (subject) body.subject = subject;
      const data = await api("/api/quiz/start", body);
      setSessionId(data.sessionId);
      setQuestions(data.questions);
      setIdx(0);
      setFeedback({});
      setStage("running");
    } catch (e) {
      setError(e.message);
    } finally {
      setStarting(false);
    }
  };

  const answer = async (optionKey) => {
    const q = questions[idx];
    // Once answered, the choice is locked: the option buttons are disabled
    // and this guard drops any further taps for the same question.
    if (!q || feedback[q.id] || answering) return;
    setAnswering(true);
    setError("");
    try {
      const data = await api("/api/quiz/answer", {
        sessionId,
        questionId: q.id,
        optionKey,
      });
      setFeedback((prev) => ({
        ...prev,
        [q.id]: {
          chosenKey: optionKey,
          correct: data.correct,
          correctKey: data.correctKey,
          solution: data.solution,
          subject: q.subject,
          chapter: data.chapter,
          topic: data.topic,
        },
      }));
      // Auto-advance to the next question so one tap per question is
      // enough. Correct answers move on quickly; wrong ones wait longer
      // so the solution can be read. Last question stays put — the user
      // finishes with "শেষ করুন". The timer only fires while the user is
      // still on this question.
      const answeredIdx = idx;
      const total = questions.length;
      if (answeredIdx < total - 1) {
        const delay = data.correct ? 1500 : 4000;
        setAutoNext(true);
        autoTimer.current = setTimeout(() => {
          autoTimer.current = null;
          setAutoNext(false);
          setIdx((i) =>
            i === answeredIdx ? Math.min(total - 1, i + 1) : i,
          );
        }, delay);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setAnswering(false);
    }
  };

  // Arrow keys for prev/next while running.
  useEffect(() => {
    if (stage !== "running") return;
    const onKey = (e) => {
      if (e.key === "ArrowRight") {
        stopAutoNext();
        setIdx((i) => Math.min(questions.length - 1, i + 1));
      }
      if (e.key === "ArrowLeft") {
        stopAutoNext();
        setIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stage, questions.length]);

  const finishPractice = () => {
    stopAutoNext();
    const answered = Object.values(feedback);
    const correct = answered.filter((f) => f.correct).length;
    const details = Object.entries(feedback).map(([id, f]) => ({
      id,
      subject: f.subject,
      chapter: f.chapter,
      topic: f.topic,
      correct: f.correct,
    }));
    saveAttempt({
      set,
      mode: "practice",
      subject: subject || null,
      score: correct,
      total: answered.length,
      details,
    });
    setStage("done");
  };

  // ---------- setup ----------
  if (stage === "setup") {
    return (
      <div className="panel">
        <h2>
          মডেল সেট <span className="num">{toBn(set)}</span> — অনুশীলন
        </h2>
        <p>
          উত্তর দিলেই সঙ্গে সঙ্গে সঠিক/ভুল জানতে পারবেন, সাথে ব্যাখ্যাও দেখতে
          পাবেন। একবার উত্তর দিলে তা আর বদলানো যাবে না, আর উত্তর দেওয়ার পর
          পরের প্রশ্নে নিজে থেকেই চলে যাবে। কোনো সময়সীমা নেই।
        </p>
        {error ? <div className="alert" role="alert">{error}</div> : null}
        <div className="field">
          <label htmlFor="subject-select">বিষয়</label>
          <select
            id="subject-select"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
          >
            <option value="">সব বিষয় (৬০টি প্রশ্ন)</option>
            {SUBJECTS.map((s) => (
              <option key={s} value={s}>
                {subjectBn(s)} (১৫টি প্রশ্ন)
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="check-row">
            <input
              type="checkbox"
              checked={shuffle}
              onChange={(e) => setShuffle(e.target.checked)}
            />
            প্রশ্নের ক্রম এলোমেলো করুন
          </label>
        </div>
        <div className="panel-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={startPractice}
            disabled={starting}
          >
            {starting ? "শুরু হচ্ছে…" : "অনুশীলন শুরু করুন"}
          </button>
          <button type="button" className="btn btn-ghost" onClick={onExit}>
            ফিরে যান
          </button>
        </div>
      </div>
    );
  }

  // ---------- done ----------
  if (stage === "done") {
    const answered = Object.values(feedback);
    const correct = answered.filter((f) => f.correct).length;
    return (
      <div className="panel">
        <h2>অনুশীলন শেষ</h2>
        <p>
          উত্তর দিয়েছেন <span className="num">{toBn(answered.length)}</span>টি
          প্রশ্নের, সঠিক হয়েছে <span className="num">{toBn(correct)}</span>টি।
        </p>
        <div className="panel-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setStage("setup");
              setFeedback({});
            }}
          >
            আবার অনুশীলন করুন
          </button>
          <button type="button" className="btn btn-ghost" onClick={onExit}>
            হোমে ফিরুন
          </button>
        </div>
      </div>
    );
  }

  // ---------- running ----------
  const q = questions[idx];
  if (!q) return <p className="loading">প্রশ্ন আসছে…</p>;
  const fb = feedback[q.id] || null;
  const answeredCount = Object.keys(feedback).length;
  const correctCount = Object.values(feedback).filter((f) => f.correct).length;
  const total = questions.length;

  return (
    <div>
      <div className="runner-top">
        <h2>
          মডেল সেট <span className="num">{toBn(set)}</span> — অনুশীলন
          {subject ? ` · ${subjectBn(subject)}` : ""}
        </h2>
        <button type="button" className="btn btn-ghost" onClick={finishPractice}>
          শেষ করুন
        </button>
      </div>

      {error ? <div className="alert" role="alert">{error}</div> : null}

      <p className="progress-line">
        প্রশ্ন <span className="num">{toBn(idx + 1)}</span>/
        <span className="num">{toBn(total)}</span> · উত্তর দেওয়া হয়েছে{" "}
        <span className="num">{toBn(answeredCount)}</span>টি · সঠিক{" "}
        <span className="num">{toBn(correctCount)}</span>টি
      </p>

      <QuestionView
        q={q}
        selectedKey={fb ? fb.chosenKey : null}
        reveal={fb ? { chosenKey: fb.chosenKey, correctKey: fb.correctKey } : null}
        disabled={Boolean(fb) || answering}
        onSelect={answer}
      />

      {fb ? (
        <div className={`feedback ${fb.correct ? "correct" : "wrong"}`}>
          <p className="verdict">
            {fb.correct ? "✓ সঠিক উত্তর!" : "✗ ভুল হয়েছে — সঠিক উত্তরটি সবুজ রঙে দেখানো হয়েছে।"}
          </p>
          {fb.solution ? (
            <p className="solution">
              <b>ব্যাখ্যা:</b> <FormattedText text={fb.solution} />
            </p>
          ) : null}
          {!fb.correct && sessionId ? (
            <AiExplanation sessionId={sessionId} questionId={q.id} chosenKey={fb.chosenKey} />
          ) : null}
          {autoNext && idx < total - 1 ? (
            <p className="auto-next">
              পরের প্রশ্নে যাচ্ছে…{" "}
              <button type="button" className="link-btn" onClick={stopAutoNext}>
                এখানেই থাকুন
              </button>
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="q-nav">
        <button
          type="button"
          className="btn"
          disabled={idx === 0}
          onClick={() => {
            stopAutoNext();
            setIdx((i) => Math.max(0, i - 1));
          }}
        >
          ← আগেরটি
        </button>
        <span className="spacer" />
        {idx < total - 1 ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              stopAutoNext();
              setIdx((i) => Math.min(total - 1, i + 1));
            }}
          >
            পরেরটি →
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            onClick={finishPractice}
          >
            শেষ করুন
          </button>
        )}
      </div>
    </div>
  );
}
