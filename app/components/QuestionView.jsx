"use client";

import FormattedText from "./FormattedText";
import { OPTION_LETTERS, subjectBn, toBn } from "../lib/client";

/**
 * Shared question display.
 *
 * Props:
 *  - q: answer-free question { id, subject, qno, question, passage?, options: [{key, text}] }
 *  - index: 0-based position in the current list (for the A/B/C/D label)
 *  - selectedKey: option key currently chosen (exam) or null
 *  - reveal: null, or { chosenKey, correctKey } once feedback is known
 *  - disabled: disable option buttons (e.g. after answering in practice)
 *  - onSelect(optionKey)
 */
export default function QuestionView({
  q,
  selectedKey,
  reveal,
  disabled,
  onSelect,
}) {
  return (
    <div className="q-card">
      <div className="q-meta">
        <span className="subject-badge">{subjectBn(q.subject)}</span>
        <span className="chip">
          প্রশ্ন <span className="num">{toBn(q.qno)}</span>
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

      <ul className="options">
        {q.options.map((opt, idx) => {
          let cls = "option-btn";
          if (reveal) {
            if (opt.key === reveal.correctKey) cls += " correct";
            else if (opt.key === reveal.chosenKey) cls += " wrong-choice";
          } else if (selectedKey === opt.key) {
            cls += " selected";
          }
          return (
            <li key={opt.key}>
              <button
                type="button"
                className={cls}
                disabled={disabled}
                onClick={() => onSelect(opt.key)}
                aria-pressed={!reveal && selectedKey === opt.key}
              >
                <span className="key" aria-hidden="true">
                  {OPTION_LETTERS[idx] || String(idx + 1)}
                </span>
                <span>
                  <FormattedText text={opt.text} />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
