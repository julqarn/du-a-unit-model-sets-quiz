"use client";

import WeakTopics from "./WeakTopics";
import {
  bestCustomScore,
  bestExamScore,
  formatDateBn,
  lastAttempt,
  lastCustomAttempt,
  subjectBn,
  toBn,
  SUBJECTS,
} from "../lib/client";

export default function Home({ meta, history, onStartExam, onStartPractice, onStartCustomExam, onPracticeSubject }) {
  return (
    <div>
      <section className="hero">
        <h2>মডেল সেট বেছে নিন</h2>
        <p>
          <span className="num">{toBn(meta.total)}</span>টি প্রশ্ন —{" "}
          <span className="num">{toBn(meta.sets.length)}</span>টি সেট, প্রতি সেটে{" "}
          <span className="num">{toBn(60)}</span>টি প্রশ্ন। সময় ধরে পরীক্ষা দিন
          অথবা নিজের মতো করে অনুশীলন করুন।
        </p>
      </section>

      <section className="panel" style={{ marginBottom: "1.5rem" }}>
        <h2>কাস্টম পরীক্ষা</h2>
        <p>
          যেকোনো একটি বিষয় বেছে নিন — প্রশ্ন সংখ্যা (
          <span className="num">{toBn(5)}</span>–
          <span className="num">{toBn(100)}</span>) আর সময় (৪৫/৬০/৯০ মিনিট,
          কাস্টম <span className="num">{toBn(5)}</span>–
          <span className="num">{toBn(300)}</span> মিনিট, অথবা সময় ছাড়া)
          নিজের ইচ্ছা মতো ঠিক করুন। প্রশ্নগুলো{" "}
          <span className="num">{toBn(meta.sets.length)}</span>টি সেট থেকে
          এলোমেলোভাবে বাছাই করা হবে।
        </p>
        <div className="counts">
          {SUBJECTS.map((s) => {
            const best = bestCustomScore(history, s);
            const last = lastCustomAttempt(history, s);
            return (
              <span className="chip" key={s}>
                {subjectBn(s)}{" "}
                {best !== null && last ? (
                  <>
                    · সেরা <b className="num">{toBn(best)}</b> · শেষ{" "}
                    <b className="num">
                      {toBn(last.score)}/{toBn(last.total)}
                    </b>
                  </>
                ) : (
                  "· এখনো দেওয়া হয়নি"
                )}
              </span>
            );
          })}
        </div>
        <div className="panel-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={onStartCustomExam}
          >
            কাস্টম পরীক্ষা দিন
          </button>
        </div>
      </section>

      <WeakTopics onPracticeSubject={onPracticeSubject} />

      <div className="set-grid">
        {meta.sets.map((s) => {
          const best = bestExamScore(history, s.set);
          const last = lastAttempt(history, s.set);
          return (
            <article className="set-card" key={s.set}>
              <h3>
                মডেল সেট <span className="num">{toBn(s.set)}</span>
              </h3>

              <div className="counts">
                {Object.entries(s.subjects).map(([subject, n]) => (
                  <span className="chip" key={subject}>
                    {subjectBn(subject)} <b className="num">{toBn(n)}</b>
                  </span>
                ))}
              </div>

              <div className="difficulty">
                <span>
                  <span className="dot dot-easy" />
                  সহজ <span className="num">{toBn(s.difficulty.easy)}</span>
                </span>
                <span>
                  <span className="dot dot-medium" />
                  মাঝারি <span className="num">{toBn(s.difficulty.medium)}</span>
                </span>
                <span>
                  <span className="dot dot-hard" />
                  কঠিন <span className="num">{toBn(s.difficulty.hard)}</span>
                </span>
                <span>
                  ধারণামূলক <span className="num">{toBn(s.conceptual)}</span>
                </span>
              </div>

              {best !== null || last ? (
                <p className="history-line">
                  {best !== null && (
                    <>
                      সেরা স্কোর{" "}
                      <b>
                        <span className="num">{toBn(best)}</span>/
                        <span className="num">{toBn(60)}</span>
                      </b>
                    </>
                  )}
                  {best !== null && last ? " · " : ""}
                  {last && (
                    <>
                      শেষ চেষ্টা{" "}
                      <span className="num">{formatDateBn(last.date)}</span> —{" "}
                      <span className="num">{toBn(last.score)}</span>/
                      <span className="num">{toBn(last.total)}</span>
                    </>
                  )}
                </p>
              ) : null}

              <div className="card-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onStartExam(s.set)}
                >
                  পরীক্ষা দিন
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => onStartPractice(s.set)}
                >
                  অনুশীলন
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
