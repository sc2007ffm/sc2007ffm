/*
 * Flashcard parser: turns lines of text (from a PDF or pasted text) into
 * flashcards grouped by topic.
 *
 * Each input line is { text, size } where size is the font size (optional).
 * Recognised patterns:
 *   Topics:     "Topic: ...", "Chapter 3 - ...", "# Heading", ALL CAPS lines,
 *               lines in a noticeably larger font than the body text.
 *   Questions:  "Q: ...", "Q1. ...", "Question 4: ...", "1. What is ...?",
 *               any line ending with "?".
 *   Answers:    "A: ...", "Answer: ...", "Ans. ...", or the text that follows
 *               a question until the next question/topic.
 *   Glossary:   "Term: definition" / "Term - definition" lines.
 */
(function (root) {
  'use strict';

  var TOPIC_RE = /^(topic|chapter|section|unit|module|lesson|part|kapitel|thema)\b\s*[\dIVXivx.]*\s*[:.\-–—]?\s*(.*)$/i;
  var MD_HEADING_RE = /^#{1,6}\s+(.+)$/;
  var Q_RE = /^(?:q|question|frage)\s*\d*\s*[:.)\-–—]\s*(.*)$/i;
  var A_STRONG_RE = /^(?:answer|ans|antwort|lösung|solution)\s*[:.)\-–—]\s*(.*)$/i;
  var A_COLON_RE = /^a\s*:\s*(.*)$/i;
  var A_DOT_RE = /^a\s*[.)]\s*(.*)$/i;
  var NUMBERED_RE = /^(\d{1,3})\s*[.)]\s+(.*)$/;
  var OPTION_RE = /^[a-hA-H]\s*[).]\s+\S/;
  var BULLET_RE = /^([•▪◦‣\-*–]|\d{1,3}[.)]|[a-hA-H][).])\s+/;
  var QWORD_RE = /^(what|why|how|when|where|which|who|whom|whose|is|are|do|does|did|can|could|should|would|will|define|explain|describe|list|name|state|compare|contrast|outline|discuss|give|identify|calculate|was|were|has|have|wer|wie|was|warum|wann|wo|welche|nenne|erkläre|beschreibe)\b/i;
  var DEF_RE = /^([^:–—]{1,60}?)\s*(?::|\s[–—-]\s)\s*(.{3,})$/;
  var PAGE_NUM_RE = /^(page\s*)?\d{1,4}(\s*(of|\/)\s*\d{1,4})?$/i;

  function median(values) {
    if (!values.length) return 0;
    var s = values.slice().sort(function (a, b) { return a - b; });
    var m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  function bodyFontSize(lines) {
    // Weight each line's size by its length so long body paragraphs dominate.
    var sizes = [];
    lines.forEach(function (l) {
      if (!l.size) return;
      var n = Math.min(Math.ceil(l.text.length / 10), 20);
      for (var i = 0; i < n; i++) sizes.push(l.size);
    });
    return median(sizes);
  }

  function isAllCapsHeading(t) {
    var letters = t.replace(/[^A-Za-zÄÖÜäöüß]/g, '');
    if (letters.length < 4 || t.length > 70) return false;
    if (/[?]$/.test(t)) return false;
    return letters === letters.toUpperCase() && /[A-ZÄÖÜ]/.test(letters);
  }

  function joinText(prev, next) {
    if (!prev) return next;
    if (BULLET_RE.test(next)) return prev + '\n' + next;
    if (/[A-Za-zäöü]-$/.test(prev) && /^[a-zäöü]/.test(next)) return prev.slice(0, -1) + next;
    return prev + ' ' + next;
  }

  function cleanTopic(t) {
    return t.replace(/^#+\s*/, '').replace(/[:\s]+$/, '').trim();
  }

  function parse(lines) {
    lines = (lines || [])
      .map(function (l) { return typeof l === 'string' ? { text: l } : l; })
      .map(function (l) { return { text: (l.text || '').replace(/\s+/g, ' ').trim(), size: l.size || 0 }; })
      .filter(function (l) { return l.text && !PAGE_NUM_RE.test(l.text); });

    var body = bodyFontSize(lines);
    var cards = [];
    var topic = 'General';
    var cur = null;

    function flush() {
      if (!cur) return;
      var q = cur.q.trim();
      var a = cur.a.trim();
      // Explicit "Q:" block with no answer marker: first line is the question.
      if (!a && cur.qLines.length > 1 && !/\?/.test(q)) {
        q = cur.qLines[0];
        a = cur.qLines.slice(1).reduce(joinText, '');
      }
      if (q) cards.push({ topic: cur.topic, q: q, a: a, kind: cur.kind });
      cur = null;
    }

    function startCard(q, kind) {
      flush();
      cur = { topic: topic, q: q, qLines: q ? [q] : [], a: '', inAnswer: false, kind: kind };
      if (kind === 'question' && /\?\s*$/.test(q)) cur.qDone = true;
    }

    function addToQuestion(t) {
      cur.q = joinText(cur.q, t);
      cur.qLines.push(t);
      if (/\?\s*$/.test(t)) cur.qDone = true;
    }

    function addToAnswer(t) {
      cur.inAnswer = true;
      if (t) cur.a = joinText(cur.a, t);
    }

    for (var i = 0; i < lines.length; i++) {
      var t = lines[i].text;
      var size = lines[i].size;
      var m;

      // ---- Topics -------------------------------------------------------
      var topicName = null;
      if ((m = t.match(MD_HEADING_RE))) topicName = m[1];
      else if ((m = t.match(TOPIC_RE)) && t.length <= 100 && !/\?$/.test(t)) topicName = t;
      else if (body && size >= body * 1.2 && t.length <= 90 && !/\?$/.test(t) && !Q_RE.test(t)) topicName = t;
      else if (isAllCapsHeading(t) && !/[.,;]$/.test(t)) topicName = t;

      if (topicName) {
        flush();
        topic = cleanTopic(topicName) || topic;
        continue;
      }

      // ---- Explicit answer markers -------------------------------------
      if (cur && (m = t.match(A_STRONG_RE) || t.match(A_COLON_RE))) {
        addToAnswer(m[1]);
        continue;
      }
      if (cur && cur.kind === 'explicit' && !cur.inAnswer && (m = t.match(A_DOT_RE))) {
        addToAnswer(m[1]);
        continue;
      }

      // ---- Explicit question markers ------------------------------------
      if ((m = t.match(Q_RE))) {
        startCard(m[1], 'explicit');
        continue;
      }

      // ---- Numbered questions ------------------------------------------
      if ((m = t.match(NUMBERED_RE))) {
        var rest = m[2];
        var looksLikeQ = /\?/.test(rest) || QWORD_RE.test(rest);
        var inQuestionDoc = cards.length > 0 || cur;
        if (looksLikeQ && !(cur && cur.inAnswer && !/\?/.test(rest) && cur.kind !== 'question')) {
          startCard(rest, 'question');
          continue;
        }
        if (!cur && !inQuestionDoc && rest.length < 200) {
          startCard(rest, 'question');
          continue;
        }
      }

      // ---- Multiple choice options stay on the question side ------------
      if (cur && !cur.inAnswer && OPTION_RE.test(t)) {
        cur.q = joinText(cur.q, t);
        cur.qLines.push(t);
        continue;
      }

      // ---- Plain question lines ("...?") --------------------------------
      if (/\?\s*$/.test(t)) {
        if (cur && !cur.inAnswer && !cur.qDone) { addToQuestion(t); continue; }
        if (!cur || cur.inAnswer || cur.qDone) { startCard(t, 'question'); continue; }
      }

      // ---- Continuations -------------------------------------------------
      if (cur) {
        if (cur.kind === 'definition' && (m = t.match(DEF_RE)) && m[1].split(/\s+/).length <= 6) {
          startCard(m[1], 'definition');
          addToAnswer(m[2]);
          continue;
        }
        if (cur.kind === 'explicit' && !cur.inAnswer && !cur.qDone) { addToQuestion(t); continue; }
        if (cur.kind === 'question' && !cur.inAnswer && !cur.qDone && QWORD_RE.test(cur.q)) { addToQuestion(t); continue; }
        addToAnswer(t);
        continue;
      }

      // ---- Glossary style "Term: definition" ----------------------------
      if ((m = t.match(DEF_RE)) && m[1].split(/\s+/).length <= 6) {
        startCard(m[1], 'definition');
        addToAnswer(m[2]);
        continue;
      }

      // Text before any question in a section is ignored (intro prose).
    }
    flush();

    return cards.map(function (c) {
      return { topic: c.topic, q: c.q, a: c.a };
    });
  }

  var api = { parse: parse };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FlashParser = api;
})(this);
