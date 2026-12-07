"use client";

import { Fragment } from "react";

/**
 * Renders question/solution plain text with light math notation:
 *  - ^x / ^{...} / ^(...)  -> superscript
 *  - _x / _{...}           -> subscript (a run of 2+ underscores is an
 *    English fill-in-the-blank and is left untouched)
 *  - simple a/b fractions (digits, or a single letter vs digits) ->
 *    stacked inline fraction; anything else (Cp/Cv, d²x/dt²) stays as text.
 * Most of the data already uses Unicode superscripts/subscripts, so this
 * only touches the ASCII ^ / _ / fraction forms.
 */

function parse(text) {
  const nodes = [];
  let i = 0;
  let buf = "";

  const flush = () => {
    if (buf) {
      nodes.push(buf);
      buf = "";
    }
  };

  const isWordChar = (c) => /[A-Za-z0-9]/.test(c || "");

  while (i < text.length) {
    const ch = text[i];

    // --- superscript: ^{...} / ^(...) / ^x ---
    if (ch === "^") {
      const next = text[i + 1];
      if (next === "{") {
        const end = text.indexOf("}", i + 2);
        if (end !== -1) {
          flush();
          nodes.push(
            <sup key={i}>
              <FormattedText text={text.slice(i + 2, end)} />
            </sup>
          );
          i = end + 1;
          continue;
        }
      } else if (next === "(") {
        const end = text.indexOf(")", i + 2);
        if (end !== -1) {
          flush();
          nodes.push(
            <sup key={i}>
              <FormattedText text={text.slice(i + 2, end)} />
            </sup>
          );
          i = end + 1;
          continue;
        }
      } else if (next && next !== " " && next !== "^") {
        flush();
        nodes.push(<sup key={i}>{next}</sup>);
        i += 2;
        continue;
      }
      buf += ch;
      i += 1;
      continue;
    }

    // --- subscript: _{...} / _abc (single _ only; ___ blanks untouched) ---
    if (ch === "_") {
      const next = text[i + 1];
      if (next === "_") {
        // fill-in-the-blank run — keep verbatim
        let j = i;
        while (text[j] === "_") j += 1;
        buf += text.slice(i, j);
        i = j;
        continue;
      }
      if (next === "{") {
        const end = text.indexOf("}", i + 2);
        if (end !== -1) {
          flush();
          nodes.push(
            <sub key={i}>
              <FormattedText text={text.slice(i + 2, end)} />
            </sub>
          );
          i = end + 1;
          continue;
        }
      } else if (next && /[A-Za-z0-9]/.test(next)) {
        let j = i + 1;
        while (j < text.length && /[A-Za-z0-9]/.test(text[j])) j += 1;
        flush();
        nodes.push(<sub key={i}>{text.slice(i + 1, j)}</sub>);
        i = j;
        continue;
      }
      buf += ch;
      i += 1;
      continue;
    }

    // --- simple fraction: digits, or single letter vs digits ---
    if (/[0-9A-Za-z]/.test(ch)) {
      const m = text.slice(i).match(/^([0-9]+|[A-Za-z])\/([0-9]+|[A-Za-z])(?![0-9A-Za-z])/);
      if (m) {
        const before = text[i - 1];
        const after = text[i + m[0].length];
        const sidesOk =
          (/^[0-9]+$/.test(m[1]) && /^[0-9]+$/.test(m[2])) ||
          (m[1].length === 1 && /^[0-9]+$/.test(m[2])) ||
          (/^[0-9]+$/.test(m[1]) && m[2].length === 1);
        if (sidesOk && !isWordChar(before) && !isWordChar(after)) {
          flush();
          nodes.push(
            <span className="frac" key={i}>
              <span className="num-top">
                <FormattedText text={m[1]} />
              </span>
              <span className="num-bottom">
                <FormattedText text={m[2]} />
              </span>
            </span>
          );
          i += m[0].length;
          continue;
        }
      }
    }

    buf += ch;
    i += 1;
  }

  flush();
  return nodes;
}

export default function FormattedText({ text }) {
  if (text === null || text === undefined) return null;
  const nodes = parse(String(text));
  return (
    <>
      {nodes.map((n, idx) =>
        typeof n === "string" ? <Fragment key={idx}>{n}</Fragment> : n
      )}
    </>
  );
}
