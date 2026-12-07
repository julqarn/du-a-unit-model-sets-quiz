"use client";

import { useCallback, useEffect, useState } from "react";
import Home from "./components/Home";
import ExamRunner from "./components/ExamRunner";
import PracticeRunner from "./components/PracticeRunner";
import { api, loadHistory, toBn } from "./lib/client";

function ThemeToggle() {
  const [theme, setTheme] = useState("light");

  useEffect(() => {
    const current =
      document.documentElement.getAttribute("data-theme") || "light";
    setTheme(current);
  }, []);

  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("du-quiz-theme", next);
    } catch {
      // storage unavailable — theme still applies for this visit
    }
    setTheme(next);
  };

  return (
    <button
      type="button"
      className="icon-btn"
      onClick={toggle}
      aria-label={theme === "dark" ? "আলো মোডে যান" : "অন্ধকার মোডে যান"}
    >
      {theme === "dark" ? "☀️ আলো" : "🌙 অন্ধকার"}
    </button>
  );
}

export default function Page() {
  const [view, setView] = useState({ name: "home" });
  const [meta, setMeta] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadMeta = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api("/api/meta");
      setMeta(data);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMeta();
    setHistory(loadHistory());
  }, [loadMeta]);

  const goHome = () => {
    setHistory(loadHistory());
    setView({ name: "home" });
  };

  return (
    <div className="container">
      <header className="site-header">
        <button
          type="button"
          className="brand-btn"
          onClick={goHome}
          aria-label="হোমে ফিরুন"
        >
          <h1>ঢাকা বিশ্ববিদ্যালয় A ইউনিট — মডেল সেট কুইজ</h1>
          <p className="sub">
            {meta ? (
              <>
                <span className="num">{toBn(meta.sets.length)}</span>টি মডেল
                সেট · <span className="num">{toBn(meta.total)}</span>টি MCQ ·
                সময় ধরে পরীক্ষা ও অনুশীলন
              </>
            ) : (
              "মডেল সেট কুইজ · সময় ধরে পরীক্ষা ও অনুশীলন"
            )}
          </p>
        </button>
        <ThemeToggle />
      </header>

      {view.name === "home" && (
        <>
          {loading ? (
            <p className="loading">সেটগুলো আসছে…</p>
          ) : error || !meta ? (
            <div className="alert" role="alert">
              {error || "সেটের তথ্য পাওয়া যায়নি।"}{" "}
              <button
                type="button"
                className="btn btn-sm"
                onClick={loadMeta}
                style={{ marginLeft: "0.5rem" }}
              >
                আবার চেষ্টা করুন
              </button>
            </div>
          ) : (
            <Home
              meta={meta}
              history={history}
              onStartExam={(set) => setView({ name: "exam", set })}
              onStartPractice={(set) => setView({ name: "practice", set })}
              onStartCustomExam={() => setView({ name: "custom-exam" })}
              onPracticeSubject={(subject) =>
                setView({ name: "custom-exam", subject })
              }
            />
          )}
        </>
      )}

      {view.name === "exam" && (
        <ExamRunner
          set={view.set}
          onPracticeSubject={(subject) =>
            setView({ name: "custom-exam", subject })
          }
          onExit={goHome}
        />
      )}

      {view.name === "custom-exam" && (
        <ExamRunner
          mode="random"
          initialSubject={view.subject}
          onPracticeSubject={(subject) =>
            setView({ name: "custom-exam", subject })
          }
          onExit={goHome}
        />
      )}

      {view.name === "practice" && (
        <PracticeRunner set={view.set} onExit={goHome} />
      )}
    </div>
  );
}
