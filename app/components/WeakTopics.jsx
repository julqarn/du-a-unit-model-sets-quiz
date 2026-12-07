"use client";

import { useState } from "react";
import {
  computeSubjectAccuracy,
  computeWeakTopics,
  detailedAttemptCount,
  loadHistory,
  subjectBn,
  toBn,
  MIN_TOPIC_ATTEMPTS,
} from "../lib/client";

/**
 * Weak-topic card, computed locally from attempt history (localStorage).
 *
 * Props: { onPracticeSubject } — called with the subject when the user taps
 * a weak topic's "custom exam" button. When no callback is given the
 * buttons are hidden. Loads history itself so it is always fresh (e.g. on
 * a results screen right after the attempt was saved).
 *
 * A chapter is ranked only after MIN_TOPIC_ATTEMPTS attempts in it.
 */
export default function WeakTopics({ onPracticeSubject }) {
  const [history] = useState(() => loadHistory());
  const weak = computeWeakTopics(history);
  const subjects = computeSubjectAccuracy(history);
  const detailed = detailedAttemptCount(history);

  return (
    <section className="panel weak-panel">
      <h2>তোমার দুর্বল টপিক</h2>
      {detailed === 0 ? (
        <p>
          এখনো কোনো পরীক্ষা বা অনুশীলনের হিসাব নেই। কয়েকটি পরীক্ষা দিলে
          এখানে তোমার দুর্বল টপিকগুলোর বিশ্লেষণ দেখাবে।
        </p>
      ) : weak.length === 0 ? (
        <p>
          আরো কয়েকটি পরীক্ষা দিলে এখানে বিশ্লেষণ দেখাবে — একটি টপিকে কমপক্ষে{" "}
          <span className="num">{toBn(MIN_TOPIC_ATTEMPTS)}</span>টি প্রশ্নের
          উত্তর দেওয়া থাকলে সেটি এখানে আসে। এখন পর্যন্ত{" "}
          <span className="num">{toBn(detailed)}</span>টি প্রশ্নের হিসাব জমা
          আছে।
        </p>
      ) : (
        <>
          <p>
            সবচেয়ে কম সঠিক হওয়া টপিকগুলো — একটিতে ক্লিক করলেই সেই বিষয়ের
            কাস্টম পরীক্ষা শুরু করতে পারবে।
          </p>
          <ul className="weak-list">
            {weak.map((w) => (
              <li className="weak-row" key={`${w.subject}|||${w.chapter}`}>
                <div className="weak-info">
                  <span className="subject-badge">{subjectBn(w.subject)}</span>
                  <span className="weak-chapter">{w.chapter}</span>
                  <span className="weak-stats num">
                    {toBn(w.accuracy)}% সঠিক · {toBn(w.correct)}/
                    {toBn(w.attempted)}টি
                  </span>
                </div>
                {onPracticeSubject ? (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onPracticeSubject(w.subject)}
                  >
                    এই বিষয়ে কাস্টম পরীক্ষা
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}
      {subjects.length > 0 ? (
        <div className="subject-bars" style={{ marginTop: "1rem" }}>
          <h3>বিষয়ভিত্তিক সঠিকের হার</h3>
          {subjects.map((s) => (
            <div className="bar-row" key={s.subject}>
              <span>{subjectBn(s.subject)}</span>
              <span className="bar-track">
                <span className="bar-fill" style={{ width: `${s.accuracy}%` }} />
              </span>
              <span className="bar-score num">
                {toBn(s.accuracy)}% · {toBn(s.correct)}/{toBn(s.attempted)}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
