(function () {
  'use strict';

  var STORE_KEY = 'pdf-flashcards.decks.v1';
  var $ = function (id) { return document.getElementById(id); };

  if (window.pdfjsLib) {
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }

  // ---------------------------------------------------------------- storage
  var decks = load();
  var current = null; // deck being edited / studied

  function load() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || []; }
    catch (e) { return []; }
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(decks)); }
    catch (e) { /* storage unavailable: decks live for this visit only */ }
  }
  function uid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36); }

  function makeDeck(name, cards) {
    return {
      id: uid(),
      name: name,
      created: Date.now(),
      cards: cards.map(function (c) {
        return { id: uid(), topic: c.topic || 'General', q: c.q || '', a: c.a || '', known: !!c.known };
      })
    };
  }

  // ------------------------------------------------------------------ views
  function show(view) {
    ['home', 'edit', 'study'].forEach(function (v) { $('view-' + v).hidden = v !== view; });
    window.scrollTo(0, 0);
    if (view === 'home') renderDeckList();
  }
  document.querySelectorAll('[data-go="home"]').forEach(function (b) {
    b.addEventListener('click', function () { show('home'); });
  });

  function setStatus(msg, isError) {
    var s = $('status');
    s.textContent = msg;
    s.className = 'status' + (isError ? ' error' : '');
  }

  // ------------------------------------------------------------- PDF input
  async function extractLines(file) {
    var data = await file.arrayBuffer();
    var pdf = await pdfjsLib.getDocument({ data: data }).promise;
    var lines = [];
    for (var p = 1; p <= pdf.numPages; p++) {
      setStatus('Reading page ' + p + ' of ' + pdf.numPages + '…');
      var page = await pdf.getPage(p);
      var content = await page.getTextContent();
      var items = content.items
        .filter(function (it) { return it.str && it.str.trim(); })
        .map(function (it) {
          var h = Math.hypot(it.transform[2], it.transform[3]) || it.height || 10;
          return { str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: h };
        });
      items.sort(function (a, b) { return Math.abs(b.y - a.y) > 2 ? b.y - a.y : a.x - b.x; });

      var line = null;
      items.forEach(function (it) {
        if (line && Math.abs(line.y - it.y) <= Math.max(2, it.h * 0.4)) {
          var gap = it.x - line.end;
          line.text += (gap > it.h * 0.15 && !/\s$/.test(line.text) && !/^\s/.test(it.str) ? ' ' : '') + it.str;
          line.end = it.x + it.w;
          line.size = Math.max(line.size, it.h);
        } else {
          if (line) lines.push(line);
          line = { text: it.str, y: it.y, end: it.x + it.w, size: it.h };
        }
      });
      if (line) lines.push(line);
    }
    return lines;
  }

  async function handleFile(file) {
    if (!file) return;
    var name = file.name.replace(/\.(pdf|txt)$/i, '');
    try {
      var lines;
      if (/\.txt$/i.test(file.name) || file.type === 'text/plain') {
        lines = (await file.text()).split(/\r?\n/);
      } else {
        if (!window.pdfjsLib) throw new Error('The PDF reader could not be loaded. Check your internet connection.');
        setStatus('Opening ' + file.name + '…');
        lines = await extractLines(file);
        if (!lines.length) {
          setStatus('No text found in this PDF. It may be a scanned image; try a PDF with selectable text.', true);
          return;
        }
      }
      createFromLines(name, lines);
    } catch (err) {
      console.error(err);
      setStatus('Could not read that file: ' + err.message, true);
    }
  }

  function createFromLines(name, lines) {
    var cards = FlashParser.parse(lines);
    if (!cards.length) {
      setStatus('No questions were found. You can still add cards by hand.', true);
    } else {
      setStatus('');
    }
    var deck = makeDeck(name || 'Untitled deck', cards);
    decks.unshift(deck);
    save();
    openEditor(deck);
  }

  var dz = $('dropzone');
  $('file-input').addEventListener('change', function (e) { handleFile(e.target.files[0]); e.target.value = ''; });
  dz.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('file-input').click(); }
  });
  ['dragenter', 'dragover'].forEach(function (ev) {
    dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('over'); });
  });
  ['dragleave', 'drop'].forEach(function (ev) {
    dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('over'); });
  });
  dz.addEventListener('drop', function (e) { handleFile(e.dataTransfer.files[0]); });

  $('paste-btn').addEventListener('click', function () {
    var text = $('paste-text').value;
    if (!text.trim()) return;
    createFromLines('Pasted notes', text.split(/\r?\n/));
    $('paste-text').value = '';
  });

  // -------------------------------------------------------------- deck list
  function renderDeckList() {
    var el = $('deck-list');
    el.innerHTML = '';
    if (!decks.length) {
      el.innerHTML = '<p class="empty">No decks yet. Upload a PDF to create your first one.</p>';
      return;
    }
    decks.forEach(function (d) {
      var known = d.cards.filter(function (c) { return c.known; }).length;
      var topics = new Set(d.cards.map(function (c) { return c.topic; })).size;
      var row = document.createElement('div');
      row.className = 'deck';
      row.innerHTML =
        '<div><h3></h3><div class="meta"></div></div>' +
        '<div class="row"><button class="btn primary" data-a="study">Study</button>' +
        '<button class="btn ghost" data-a="edit">Edit</button>' +
        '<button class="btn ghost danger" data-a="del" aria-label="Delete deck">Delete</button></div>';
      row.querySelector('h3').textContent = d.name;
      row.querySelector('.meta').textContent =
        d.cards.length + ' cards · ' + topics + ' topic' + (topics === 1 ? '' : 's') + ' · ' + known + ' known';
      row.addEventListener('click', function (e) {
        var a = e.target.dataset.a;
        if (a === 'study') openStudy(d);
        else if (a === 'edit') openEditor(d);
        else if (a === 'del') {
          if (e.target.dataset.armed) {
            decks = decks.filter(function (x) { return x !== d; });
            save();
            renderDeckList();
          } else {
            e.target.dataset.armed = '1';
            e.target.textContent = 'Click again to delete';
          }
        }
      });
      el.appendChild(row);
    });
  }

  $('import-input').addEventListener('change', async function (e) {
    var f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      var data = JSON.parse(await f.text());
      if (!Array.isArray(data.cards)) throw new Error('missing "cards" list');
      decks.unshift(makeDeck(data.name || f.name.replace(/\.json$/i, ''), data.cards));
      save();
      renderDeckList();
      setStatus('Imported ' + data.cards.length + ' cards.');
    } catch (err) {
      setStatus('That file is not a valid deck: ' + err.message, true);
    }
  });

  // ----------------------------------------------------------------- editor
  function openEditor(deck) {
    current = deck;
    $('deck-name').value = deck.name;
    renderEditor();
    show('edit');
  }

  function topicsOf(deck) {
    var seen = [];
    deck.cards.forEach(function (c) { if (seen.indexOf(c.topic) < 0) seen.push(c.topic); });
    return seen;
  }

  function renderEditor() {
    var el = $('card-editor');
    el.innerHTML = '';
    var missing = current.cards.filter(function (c) { return !c.a.trim(); }).length;
    var topics = topicsOf(current);
    $('edit-summary').textContent =
      current.cards.length + ' cards in ' + topics.length + ' topic' + (topics.length === 1 ? '' : 's') + '.' +
      (missing ? ' ' + missing + ' card' + (missing === 1 ? ' has' : 's have') + ' no answer yet (outlined in red).' : '') +
      ' Changes are saved automatically.';

    topics.forEach(function (t) {
      var group = document.createElement('div');
      group.className = 'topic-group';
      var h = document.createElement('h3');
      h.textContent = t;
      group.appendChild(h);
      current.cards.filter(function (c) { return c.topic === t; }).forEach(function (c) {
        group.appendChild(cardEditor(c));
      });
      el.appendChild(group);
    });
  }

  function cardEditor(card) {
    var row = document.createElement('div');
    row.className = 'ce' + (card.a.trim() ? '' : ' missing');
    row.innerHTML =
      '<input class="topic-input" aria-label="Topic">' +
      '<textarea aria-label="Question (front)" placeholder="Question"></textarea>' +
      '<textarea aria-label="Answer (back)" placeholder="Answer"></textarea>' +
      '<button class="btn ghost danger del" aria-label="Delete card">✕</button>';
    var topic = row.children[0], q = row.children[1], a = row.children[2];
    topic.value = card.topic; q.value = card.q; a.value = card.a;
    q.addEventListener('input', function () { card.q = q.value; save(); });
    a.addEventListener('input', function () {
      card.a = a.value; save();
      row.classList.toggle('missing', !card.a.trim());
    });
    topic.addEventListener('change', function () { card.topic = topic.value.trim() || 'General'; save(); renderEditor(); });
    row.querySelector('.del').addEventListener('click', function () {
      current.cards = current.cards.filter(function (c) { return c !== card; });
      save();
      renderEditor();
    });
    return row;
  }

  $('deck-name').addEventListener('input', function (e) { current.name = e.target.value || 'Untitled deck'; save(); });
  $('add-card').addEventListener('click', function () {
    var topics = topicsOf(current);
    current.cards.push({ id: uid(), topic: topics[topics.length - 1] || 'General', q: '', a: '', known: false });
    save();
    renderEditor();
    var areas = $('card-editor').querySelectorAll('textarea');
    var last = areas[areas.length - 2];
    if (last) { last.focus(); last.scrollIntoView({ block: 'center' }); }
  });
  $('export-deck').addEventListener('click', function () {
    var data = { name: current.name, cards: current.cards.map(function (c) { return { topic: c.topic, q: c.q, a: c.a }; }) };
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = current.name.replace(/[^\w\- ]+/g, '').trim() + '.json';
    link.click();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
  });
  $('study-from-edit').addEventListener('click', function () { openStudy(current); });
  $('edit-from-study').addEventListener('click', function () { openEditor(current); });

  // ------------------------------------------------------------------ study
  var study = { topics: new Set(), queue: [], index: 0, missed: [], total: 0, known: 0 };

  function openStudy(deck) {
    current = deck;
    if (!deck.cards.length) { openEditor(deck); return; }
    $('study-title').textContent = deck.name;
    study.topics = new Set(topicsOf(deck));
    renderChips();
    startRound();
    show('study');
  }

  function renderChips() {
    var el = $('topic-filter');
    el.innerHTML = '';
    var all = topicsOf(current);
    if (all.length < 2) return;
    var allBtn = chip('All topics', study.topics.size === all.length, function () {
      study.topics = new Set(study.topics.size === all.length ? [] : all);
      renderChips(); startRound();
    });
    el.appendChild(allBtn);
    all.forEach(function (t) {
      var n = current.cards.filter(function (c) { return c.topic === t; }).length;
      el.appendChild(chip(t + ' (' + n + ')', study.topics.has(t), function () {
        if (study.topics.has(t)) study.topics.delete(t); else study.topics.add(t);
        renderChips(); startRound();
      }));
    });
  }

  function chip(label, on, fn) {
    var b = document.createElement('button');
    b.className = 'chip';
    b.textContent = label;
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.addEventListener('click', fn);
    return b;
  }

  function shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  function startRound(cards) {
    if (!cards) {
      cards = current.cards.filter(function (c) {
        return study.topics.has(c.topic) && (!$('opt-unknown').checked || !c.known);
      });
    }
    study.queue = $('opt-shuffle').checked ? shuffle(cards.slice()) : cards.slice();
    study.index = 0;
    study.missed = [];
    study.known = 0;
    study.total = study.queue.length;
    renderCard();
  }

  function renderCard() {
    var card = study.queue[study.index];
    var fc = $('flashcard');
    fc.classList.remove('flipped');
    var done = !card;
    $('card-stage').hidden = done;
    $('done').hidden = !done;
    var pct = study.total ? Math.round(study.index / study.total * 100) : 0;
    $('progress-bar').style.width = (done ? 100 : pct) + '%';

    if (done) {
      $('progress-text').textContent = '';
      if (!study.total) {
        $('done-text').textContent = $('opt-unknown').checked
          ? 'You already know every card in the selected topics. Untick "Only cards I don\'t know yet" to review them all.'
          : 'Pick at least one topic above.';
        $('again-missed').hidden = true;
      } else {
        $('done-text').textContent = 'You knew ' + study.known + ' of ' + study.total + ' cards.' +
          (study.missed.length ? ' ' + study.missed.length + ' to practise again.' : ' Perfect round!');
        $('again-missed').hidden = !study.missed.length;
      }
      return;
    }
    var reverse = $('opt-reverse').checked;
    $('progress-text').textContent = 'Card ' + (study.index + 1) + ' of ' + study.total;
    $('card-topic').textContent = card.topic;
    $('card-front').textContent = "bolo jaan : "+(reverse ? card.a : card.q) || '(empty)';
    $('card-back').textContent = "yeh raha sahi jawab : " + (reverse ? card.q : card.a) || '(no answer — add one in Edit cards)';
  }

  function flip() { $('flashcard').classList.toggle('flipped'); }

  function grade(knewIt) {
    var card = study.queue[study.index];
    if (!card) return;
    card.known = knewIt;
    if (knewIt) study.known++; else study.missed.push(card);
    save();
    study.index++;
    renderCard();
  }

  $('flashcard').addEventListener('click', flip);
  $('btn-know').addEventListener('click', function () { grade(true); });
  $('btn-again').addEventListener('click', function () { grade(false); });
  $('restart').addEventListener('click', function () { startRound(); });
  $('again-all').addEventListener('click', function () { startRound(); });
  $('again-missed').addEventListener('click', function () { startRound(study.missed.slice()); });
  ['opt-shuffle', 'opt-unknown', 'opt-reverse'].forEach(function (id) {
    $(id).addEventListener('change', function () { startRound(); });
  });

  document.addEventListener('keydown', function (e) {
    if ($('view-study').hidden || e.target.matches('input, textarea')) return;
    if (e.key === ' ' || e.key === 'Enter') {
      if (e.target.closest('button, label')) return; // let the focused control act natively
      e.preventDefault(); flip();
    }
    else if (e.key === '1' || e.key === 'ArrowLeft') grade(false);
    else if (e.key === '2' || e.key === 'ArrowRight') grade(true);
  });

  show('home');
})();
