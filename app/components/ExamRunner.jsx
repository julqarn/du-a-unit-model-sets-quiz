"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import QuestionView from "./QuestionView";
import FormattedText from "./FormattedText";
import AiExplanation from "./AiExplanation";
import WeakTopics from "./WeakTopics";
import {
  api,
  fmtClock,
  saveAttempt,
  subjectBn,
  toBn,
  SUBJECTS,
} from "../lib/client";

const DURATIONS = [45, 60, 90];

const MIN_COUNT = 5;
const MAX_COUNT = 100;

// Shared timer picker (presets + custom minutes + untimed), used by both
// the set-exam and the random custom-exam setup screens.
function TimerPicker({
  timerMode,
  setTimerMode,
  durationMin,
  setDurationMin,
  customMin,
  setCustomMin,
  customError,
  setCustomError,
  effectiveDuration,
}) {
  return (
    <>
      <div className="field">
        <label id="dur-label">সময় বেছে নিন</label>
        <div className="seg" role="group" aria-labelledby="dur-label">
          {DURATIONS.map((d) => (
            <button
              type="button"
              key={d}
              className="seg-btn"
              aria-pressed={timerMode === "preset" && durationMin === d}
              onClick={() => {
                setTimerMode("preset");
                setDurationMin(d);
              }}
            >
              <span className="num">{toBn(d)}</span> মিনিট
            </button>
          ))}
          <button
            type="button"
            className="seg-btn"
            aria-pressed={timerMode === "custom"}
            onClick={() => setTimerMode("custom")}
          >
            কাস্টম
          </button>
          <button
            type="button"
            className="seg-btn"
            aria-pressed={timerMode === "untimed"}
            onClick={() => setTimerMode("untimed")}
          >
            সময় ছাড়া
          </button>
        </div>
      </div>
      {timerMode === "custom" ? (
        <div className="field">
          <label htmlFor="custom-min">কাস্টম সময় (মিনিট)</label>
          <input
            id="custom-min"
            className="num-input"
            type="number"
            inputMode="numeric"
            min={5}
            max={300}
            step={1}
            value={customMin}
            onChange={(e) => {
              const v = e.target.value.replace(/[^0-9]/g, "");
              setCustomMin(v);
              setCustomError("");
            }}
            aria-describedby="custom-min-hint"
          />
          <p className="hint" id="custom-min-hint">
            ৫ থেকে ৩০০ মিনিটের মধ্যে যেকোনো সময় লিখুন।
          </p>
          {customError ? (
            <div className="alert" role="alert">{customError}</div>
          ) : null}
        </div>
      ) : null}
      <p className="chosen-time">
        {timerMode === "untimed" ? (
          <>
            নির্বাচিত সময়: <b>সময় ছাড়া</b> — কোনো কাউন্টডাউন থাকবে না।
          </>
        ) : (
          <>
            নির্বাচিত সময়:{" "}
            <b>
              <span className="num">{toBn(effectiveDuration || 0)}</span> মিনিট
            </b>
          </>
        )}
      </p>
    </>
  );
}

function Palette({ questions, idx, answers, marked, onJump }) {
  return (
    <div className="palette-box">
      <h3>প্রশ্ন তালিকা</h3>
      <div className="palette-grid" role="group" aria-label="প্রশ্ন তালিকা">
        {questions.map((q, i) => {
          let cls = "palette-btn";
          if (i === idx) cls += " current";
          if (answers[q.id]) cls += " answered";
          if (marked.has(q.id)) cls += " marked";
          return (
            <button
              type="button"
              key={q.id}
              className={cls}
              onClick={() => onJump(i)}
              aria-label={`প্রশ্ন ${i + 1}${answers[q.id] ? " — উত্তর দেওয়া হয়েছে" : ""}${marked.has(q.id) ? " — পর্যালোচনার জন্য চিহ্নিত" : ""}`}
              aria-current={i === idx ? "true" : undefined}
            >
              <span className="num">{toBn(i + 1)}</span>
            </button>
          );
        })}
      </div>
      <div className="palette-legend">
        <span>
          <span className="legend-swatch" style={{ background: "var(--correct)" }} />
          উত্তর দেওয়া
        </span>
        <span>
          <span className="legend-swatch" style={{ background: "var(--warn-bg)" }} />
          চিহ্নিত
        </span>
        <span>
          <span className="legend-swatch" style={{ background: "var(--surface)" }} />
          উত্তর হয়নি
        </span>
      </div>
    </div>
  );
}

export default function ExamRunner({ set, mode = "set", initialSubject, onPracticeSubject, onExit }) {
  const isRandom = mode === "random";
  const [stage, setStage] = useState("setup"); // setup | running | results | retry
  const [durationMin, setDurationMin] = useState(60);
  const [timerMode, setTimerMode] = useState("preset"); // preset | custom | untimed
  const [customMin, setCustomMin] = useState("60");
  const [customError, setCustomError] = useState("");
  const [randomSubject, setRandomSubject] = useState(
    initialSubject && SUBJECTS.includes(initialSubject) ? initialSubject : "Physics",
  );
  const [count, setCount] = useState("30");
  const [countError, setCountError] = useState("");
  const [examId, setExamId] = useState(null);
  const [expiresAt, setExpiresAt] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [idx, setIdx] = useState(0);
  const [answers, setAnswers] = useState({});
  const [marked, setMarked] = useState(new Set());
  const [remaining, setRemaining] = useState(null);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [result, setResult] = useState(null);
  const [retryIdx, setRetryIdx] = useState(0);
  const [error, setError] = useState("");

  const submittedRef = useRef(false);
  const answersRef = useRef(answers);
  answersRef.current = answers;

  // Effective duration: null means untimed (no countdown, no auto-submit).
  const effectiveDuration =
    timerMode === "untimed" ? null : timerMode === "custom" ? Number(customMin) : durationMin;

  const startExam = async () => {
    if (timerMode === "custom") {
      const n = Number(customMin);
      if (!Number.isInteger(n) || n < 5 || n > 300) {
        setCustomError("কাস্টম সময় ৫ থেকে ৩০০ মিনিটের মধ্যে হতে হবে।");
        return;
      }
      setCustomError("");
    }
    if (isRandom) {
      const n = Number(count);
      if (!Number.isInteger(n) || n < MIN_COUNT || n > MAX_COUNT) {
        setCountError(`প্রশ্ন সংখ্যা ${MIN_COUNT} থেকে ${MAX_COUNT}-এর মধ্যে হতে হবে।`);
        return;
      }
      setCountError("");
    }
    setStarting(true);
    setError("");
    try {
      const data = isRandom
        ? await api("/api/exam/start-random", {
            subject: randomSubject,
            count: Number(count),
            durationMin: effectiveDuration,
          })
        : await api("/api/exam/start", { set, durationMin: effectiveDuration });
      setExamId(data.examId);
      setExpiresAt(data.expiresAt);
      setQuestions(data.questions);
      setRemaining(
        data.expiresAt ? Math.max(0, Math.floor((data.expiresAt - Date.now()) / 1000)) : null,
      );
      setIdx(0);
      setAnswers({});
      setMarked(new Set());
      submittedRef.current = false;
      setStage("running");
    } catch (e) {
      setError(e.message);
    } finally {
      setStarting(false);
    }
  };

  const submitExam = useCallback(async () => {
    if (submittedRef.current || !examId) return;
    submittedRef.current = true;
    setSubmitting(true);
    setShowConfirm(false);
    setError("");
    try {
      const data = await api("/api/exam/submit", {
        examId,
        answers: answersRef.current,
      });
      setResult(data);
      // Per-question details (chapter/topic/correct) power the weak-topic
      // analysis; they come from the server's graded results.
      const details = (data.results || []).map((r) => ({
        id: r.id,
        subject: r.subject,
        chapter: r.chapter,
        topic: r.topic,
        correct: r.correct,
      }));
      // Custom exams are recorded separately (kind: "custom") so they
      // never mix into a model's set history on the home page.
      if (isRandom) {
        saveAttempt({
          mode: "exam",
          kind: "custom",
          subject: randomSubject,
          count: data.total,
          score: data.score,
          total: data.total,
          details,
        });
      } else {
        saveAttempt({ set, mode: "exam", score: data.score, total: data.total, details });
      }
      setStage("results");
    } catch (e) {
      submittedRef.current = false;
      setError(e.message);
    } finally {
      setSubmitting(false);
    }
  }, [examId, set, isRandom, randomSubject]);

  // Countdown; auto-submit at 0.
  useEffect(() => {
    if (stage !== "running" || !expiresAt) return;
    const tick = () => {
      const left = Math.floor((expiresAt - Date.now()) / 1000);
      setRemaining(Math.max(0, left));
      if (left <= 0) submitExam();
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [stage, expiresAt, submitExam]);

  // Arrow keys for prev/next while running.
  useEffect(() => {
    if (stage !== "running") return;
    const onKey = (e) => {
      if (e.key === "ArrowRight") setIdx((i) => Math.min(questions.length - 1, i + 1));
      if (e.key === "ArrowLeft") setIdx((i) => Math.max(0, i - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stage, questions.length]);

  const toggleMark = (qid) => {
    setMarked((prev) => {
      const next = new Set(prev);
      if (next.has(qid)) next.delete(qid);
      else next.add(qid);
      return next;
    });
  };

  const answeredCount = Object.keys(answers).length;
  const total = questions.length;

  // ---------- setup ----------
  if (stage === "setup") {
    return (
      <div className="panel">
        <h2>
          {isRandom ? (
            <>কাস্টম পরীক্ষা</>
          ) : (
            <>
              মডেল সেট <span className="num">{toBn(set)}</span> — পরীক্ষা
            </>
          )}
        </h2>
        {isRandom ? (
          <p>
            যেকোনো একটি বিষয় বেছে নিন — প্রশ্নগুলো <span className="num">{toBn(40)}</span>
           টি সেট থেকে এলোমেলোভাবে বাছাই করা হবে। প্রশ্ন সংখ্যা আর সময়
            নিজের ইচ্ছা মতো ঠিক করুন।
          </p>
        ) : (
          <p>
            <span className="num">{toBn(60)}</span>টি প্রশ্ন, পদার্থবিজ্ঞান →
            রসায়ন → গণিত → ইংরেজি ক্রমে। সময় থাকলে সময় শেষ হলে উত্তর নিজে
            থেকেই জমা হয়ে যাবে; সময় ছাড়া বেছে নিলে নিজের মতো করে যতক্ষণ
            খুশি পরীক্ষা দিতে পারবেন।
          </p>
        )}
        {error ? <div className="alert" role="alert">{error}</div> : null}
        {isRandom ? (
          <>
            <div className="field">
              <label id="subj-label">বিষয় বেছে নিন</label>
              <div className="seg" role="group" aria-labelledby="subj-label">
                {SUBJECTS.map((s) => (
                  <button
                    type="button"
                    key={s}
                    className="seg-btn"
                    aria-pressed={randomSubject === s}
                    onClick={() => setRandomSubject(s)}
                  >
                    {subjectBn(s)}
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <label htmlFor="custom-count">কতটি প্রশ্ন?</label>
              <input
                id="custom-count"
                className="num-input"
                type="number"
                inputMode="numeric"
                min={MIN_COUNT}
                max={MAX_COUNT}
                step={1}
                value={count}
                onChange={(e) => {
                  const v = e.target.value.replace(/[^0-9]/g, "");
                  setCount(v);
                  setCountError("");
                }}
                aria-describedby="custom-count-hint"
              />
              <p className="hint" id="custom-count-hint">
                <span className="num">{toBn(MIN_COUNT)}</span> থেকে{" "}
                <span className="num">{toBn(MAX_COUNT)}</span>টির মধ্যে যেকোনো
                সংখ্যা লিখুন।
              </p>
              {countError ? (
                <div className="alert" role="alert">{countError}</div>
              ) : null}
            </div>
          </>
        ) : null}
        <TimerPicker
          timerMode={timerMode}
          setTimerMode={setTimerMode}
          durationMin={durationMin}
          setDurationMin={setDurationMin}
          customMin={customMin}
          setCustomMin={setCustomMin}
          customError={customError}
          setCustomError={setCustomError}
          effectiveDuration={effectiveDuration}
        />
        <div className="panel-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={startExam}
            disabled={starting}
          >
            {starting ? "শুরু হচ্ছে…" : "পরীক্ষা শুরু করুন"}
          </button>
          <button type="button" className="btn btn-ghost" onClick={onExit}>
            ফিরে যান
          </button>
        </div>
      </div>
    );
  }

  // ---------- results ----------
  if (stage === "results" && result) {
    const wrong = result.results.filter((r) => !r.correct);
    const byId = new Map(questions.map((q) => [q.id, q]));
    const pct = result.total
      ? Math.round((result.score / result.total) * 100)
      : 0;
    return (
      <div>
        <div className="score-hero">
          <h2 style={{ margin: "0 0 0.5rem" }}>
            {isRandom ? (
              <>কাস্টম পরীক্ষা — {subjectBn(randomSubject)} — ফলাফল</>
            ) : (
              <>
                মডেল সেট <span className="num">{toBn(set)}</span> — ফলাফল
              </>
            )}
          </h2>
          {isRandom ? (
            <p>
              {subjectBn(randomSubject)} ·{" "}
              <span className="num">{toBn(result.total)}</span>টি প্রশ্ন ·{" "}
              {timerMode === "untimed" ? (
                "সময় ছাড়া"
              ) : (
                <>
                  <span className="num">{toBn(effectiveDuration || 0)}</span> মিনিট
                </>
              )}
            </p>
          ) : null}
          <div className="big num">
            {toBn(result.score)}/{toBn(result.total)}
          </div>
          <div className="pct num">{toBn(pct)}% সঠিক</div>
        </div>

        <div className="subject-bars">
          <h3>বিষয়ভিত্তিক ফলাফল</h3>
          {SUBJECTS.map((s) => {
            const ps = result.perSubject[s];
            if (!ps) return null;
            const p = ps.total ? Math.round((ps.correct / ps.total) * 100) : 0;
            return (
              <div className="bar-row" key={s}>
                <span>{subjectBn(s)}</span>
                <span className="bar-track">
                  <span className="bar-fill" style={{ width: `${p}%` }} />
                </span>
                <span className="bar-score num">
                  {toBn(ps.correct)}/{toBn(ps.total)}
                </span>
              </div>
            );
          })}
        </div>

        <WeakTopics onPracticeSubject={onPracticeSubject} />

        <div className="panel-actions" style={{ margin: "0 0 1.25rem" }}>
          {wrong.length > 0 && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setRetryIdx(0);
                setStage("retry");
              }}
            >
              ভুল <span className="num">{toBn(wrong.length)}</span>টি আবার চর্চা
              করুন
            </button>
          )}
          <button
            type="button"
            className="btn"
            onClick={() => {
              setStage("setup");
              setResult(null);
            }}
          >
            আবার পরীক্ষা দিন
          </button>
          <button type="button" className="btn btn-ghost" onClick={onExit}>
            হোমে ফিরুন
          </button>
        </div>

        <h3>প্রতিটি প্রশ্নের পর্যালোচনা</h3>
        <div className="review-list">
          {result.results.map((r) => {
            const q = byId.get(r.id);
            if (!q) return null;
            const chosen = q.options.find((o) => o.key === r.chosenKey);
            const correctOpt = q.options.find((o) => o.key === r.correctKey);
            return (
              <article className="review-item" key={r.id}>
                <div className="q-meta">
                  <span className="subject-badge">{subjectBn(r.subject)}</span>
                  <span className="chip">
                    প্রশ্ন <span className="num">{toBn(r.qno)}</span>
                  </span>
                  <span className={`verdict-tag ${r.correct ? "ok" : "bad"}`}>
                    {r.correct ? "✓ সঠিক" : "✗ ভুল"}
                  </span>
                </div>
                {q.passage ? (
                  <p className="passage">
                    <FormattedText text={q.passage} />
                  </p>
                ) : null}
                <p className="q-text">
                  <FormattedText text={q.question} />
                </p>
                <p className="chosen-line">
                  আপনার উত্তর:{" "}
                  {chosen ? (
                    <FormattedText text={chosen.text} />
                  ) : (
                    "উত্তর দেওয়া হয়নি"
                  )}
                </p>
                {!r.correct && correctOpt ? (
                  <p className="correct-line">
                    সঠিক উত্তর: <FormattedText text={correctOpt.text} />
                  </p>
                ) : null}
                {r.solution ? (
                  <p className="solution">
                    <b>ব্যাখ্যা:</b> <FormattedText text={r.solution} />
                  </p>
                ) : null}
                {!r.correct && examId ? (
                  <AiExplanation sessionId={examId} questionId={r.id} chosenKey={r.chosenKey} />
                ) : null}
              </article>
            );
          })}
        </div>
      </div>
    );
  }

  // ---------- retry wrong (practice-style, uses already-revealed solutions) ----------
  if (stage === "retry" && result) {
    const wrong = result.results.filter((r) => !r.correct);
    const byId = new Map(questions.map((q) => [q.id, q]));
    const r = wrong[Math.min(retryIdx, wrong.length - 1)];
    const q = r ? byId.get(r.id) : null;
    if (!q) {
      return (
        <div className="panel">
          <h2>সব ভুল প্রশ্ন শেষ</h2>
          <p>
            {isRandom
              ? "এই পরীক্ষায় আর কোনো ভুল উত্তর নেই।"
              : "এই সেটে আর কোনো ভুল উত্তর নেই।"}
          </p>
          <div className="panel-actions">
            <button type="button" className="btn btn-primary" onClick={onExit}>
              হোমে ফিরুন
            </button>
          </div>
        </div>
      );
    }
    return (
      <div>
        <div className="runner-top">
          <h2>
            ভুল প্রশ্নগুলো আবার দেখুন —{" "}
            {isRandom ? (
              subjectBn(randomSubject)
            ) : (
              <>
                সেট <span className="num">{toBn(set)}</span>
              </>
            )}
          </h2>
          <button type="button" className="btn btn-ghost" onClick={() => setStage("results")}>
            ফলাফলে ফিরুন
          </button>
        </div>
        <p className="progress-line">
          <span className="num">
            {toBn(retryIdx + 1)}/{toBn(wrong.length)}
          </span>{" "}
          · ভুল প্রশ্ন
        </p>
        <QuestionView
          q={q}
          selectedKey={r.chosenKey}
          reveal={{ chosenKey: r.chosenKey, correctKey: r.correctKey }}
          disabled
          onSelect={() => {}}
        />
        {r.solution ? (
          <div className="feedback wrong" style={{ marginTop: "1rem" }}>
            <p className="solution" style={{ marginTop: 0 }}>
              <b>ব্যাখ্যা:</b> <FormattedText text={r.solution} />
            </p>
          </div>
        ) : null}
        <div className="q-nav">
          <button
            type="button"
            className="btn"
            disabled={retryIdx === 0}
            onClick={() => setRetryIdx((i) => Math.max(0, i - 1))}
          >
            ← আগেরটি
          </button>
          <span className="spacer" />
          <button
            type="button"
            className="btn btn-primary"
            disabled={retryIdx >= wrong.length - 1}
            onClick={() => setRetryIdx((i) => Math.min(wrong.length - 1, i + 1))}
          >
            পরেরটি →
          </button>
        </div>
      </div>
    );
  }

  // ---------- running ----------
  const q = questions[idx];
  if (!q) return <p className="loading">প্রশ্ন আসছে…</p>;
  const markedCount = marked.size;
  const lowTime = remaining !== null && remaining <= 300;

  return (
    <div>
      <div className="runner-top">
        <h2>
          {isRandom ? (
            <>কাস্টম পরীক্ষা — {subjectBn(randomSubject)}</>
          ) : (
            <>
              মডেল সেট <span className="num">{toBn(set)}</span> — পরীক্ষা
            </>
          )}
        </h2>
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
          {expiresAt ? (
            <span className={`timer num${lowTime ? " low" : ""}`} role="timer" aria-label="অবশিষ্ট সময়">
              {remaining === null ? "—" : fmtClock(remaining)}
            </span>
          ) : (
            <span className="timer untimed" aria-label="সময় ছাড়া পরীক্ষা">
              সময় ছাড়া
            </span>
          )}
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => setShowConfirm(true)}
            disabled={submitting}
          >
            জমা দিন
          </button>
        </div>
      </div>

      {error ? <div className="alert" role="alert">{error}</div> : null}

      <p className="progress-line">
        প্রশ্ন <span className="num">{toBn(idx + 1)}</span>/
        <span className="num">{toBn(total)}</span> · উত্তর দেওয়া হয়েছে{" "}
        <span className="num">{toBn(answeredCount)}</span>টি
        {markedCount > 0 && (
          <>
            {" "}· চিহ্নিত <span className="num">{toBn(markedCount)}</span>টি
          </>
        )}
      </p>

      <div className="runner-grid">
        <div>
          <QuestionView
            q={q}
            selectedKey={answers[q.id] || null}
            reveal={null}
            disabled={submitting}
            onSelect={(key) =>
              setAnswers((prev) => ({ ...prev, [q.id]: key }))
            }
          />
          <div className="q-nav">
            <button
              type="button"
              className="btn"
              disabled={idx === 0}
              onClick={() => setIdx((i) => Math.max(0, i - 1))}
            >
              ← আগেরটি
            </button>
            <button
              type="button"
              className="btn mark-btn"
              aria-pressed={marked.has(q.id)}
              onClick={() => toggleMark(q.id)}
            >
              {marked.has(q.id) ? "★ চিহ্নিত করা আছে" : "☆ পর্যালোচনার জন্য চিহ্নিত করুন"}
            </button>
            <span className="spacer" />
            {idx < total - 1 ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setIdx((i) => Math.min(total - 1, i + 1))}
              >
                পরেরটি →
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowConfirm(true)}
                disabled={submitting}
              >
                জমা দিন
              </button>
            )}
          </div>
        </div>

        <Palette
          questions={questions}
          idx={idx}
          answers={answers}
          marked={marked}
          onJump={setIdx}
        />
      </div>

      {showConfirm ? (
        <div className="modal-overlay" role="presentation">
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="submit-title"
          >
            <h2 id="submit-title">পরীক্ষা জমা দিতে চান?</h2>
            <p>
              উত্তর দেওয়া হয়েছে{" "}
              <span className="num">{toBn(answeredCount)}</span>/
              <span className="num">{toBn(total)}</span>টি প্রশ্নের। উত্তর হয়নি{" "}
              <span className="num">{toBn(total - answeredCount)}</span>টি
              প্রশ্নের। জমা দেওয়ার পর আর বদলানো যাবে না।
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowConfirm(false)}
              >
                বাতিল
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={submitExam}
                disabled={submitting}
              >
                {submitting ? "জমা হচ্ছে…" : "হ্যাঁ, জমা দিন"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
