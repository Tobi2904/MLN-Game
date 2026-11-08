'use strict';
const fs = require('fs');
const path = require('path');

const FILE = process.env.QUESTIONS_FILE || path.join(__dirname, '..', 'data', 'questions.json');

// "A".."D" -> 0..3 ; số nguyên được hiểu là chỉ số bắt đầu từ 0
function parseAnswer(ans) {
  if (typeof ans === 'string') {
    const s = ans.trim().toUpperCase();
    if (/^[A-D]$/.test(s)) return s.charCodeAt(0) - 65;
    if (/^\d+$/.test(s)) return +s;
  }
  if (Number.isInteger(ans)) return ans;
  return -1;
}

function loadQuestions() {
  const raw = fs.readFileSync(FILE, 'utf8').replace(/^﻿/, '');
  const data = JSON.parse(raw);
  const list = Array.isArray(data) ? data : data && data.questions;
  if (!Array.isArray(list)) throw new Error('File câu hỏi phải là một mảng [...]');

  const out = [];
  const errors = [];
  list.forEach((q, i) => {
    const n = i + 1;
    if (!q || typeof q !== 'object') return errors.push(`Câu ${n}: không hợp lệ`);
    const text = String(q.q ?? q.question ?? '').trim();
    const options = Array.isArray(q.options) ? q.options.map((o) => String(o).trim()).filter(Boolean) : [];
    const answer = parseAnswer(q.answer);
    if (!text) return errors.push(`Câu ${n}: thiếu nội dung câu hỏi ("q")`);
    if (options.length < 2 || options.length > 4) return errors.push(`Câu ${n}: cần 2–4 đáp án ("options")`);
    if (answer < 0 || answer >= options.length) return errors.push(`Câu ${n}: "answer" phải là A/B/C/D và nằm trong số đáp án`);
    out.push({
      id: i,
      q: text,
      options,
      answer,
      explain: q.explain ? String(q.explain).trim() : '',
      shuffle: q.shuffle !== false,
    });
  });
  return { list: out, errors, file: FILE };
}

module.exports = { loadQuestions };
