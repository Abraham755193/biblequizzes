(() => {
  "use strict";

  const STORAGE_STATS_KEY = "bible_school_stats_v1";
  const STORAGE_MISTAKES_KEY = "bible_school_mistakes_v1";
  const OPTION_LETTERS = ["A", "B", "C", "D"];
  const PAGE_SIZE = 20;

  const state = {
    manifest: null,
    cache: {},
    allLoaded: false,
    allQuestions: [],
    stats: loadStats(),
    mistakes: loadMistakes(),
    quiz: {
      questions: [],
      index: 0,
      score: 0,
      streak: 0,
      maxStreak: 0,
      answered: false,
      roundMistakes: [],
      lastConfig: null,
    },
    explorer: {
      filtered: [],
      page: 1,
    },
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function loadStats() {
    try {
      const raw = localStorage.getItem(STORAGE_STATS_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return { answered: 0, correct: 0, bestStreak: 0 };
  }

  function saveStats() {
    try {
      localStorage.setItem(STORAGE_STATS_KEY, JSON.stringify(state.stats));
    } catch (_) {}
  }

  function loadMistakes() {
    try {
      const raw = localStorage.getItem(STORAGE_MISTAKES_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return [];
  }

  function saveMistakes() {
    try {
      localStorage.setItem(STORAGE_MISTAKES_KEY, JSON.stringify(state.mistakes));
    } catch (_) {}
    updateMistakesBadge();
  }

  function updateMistakesBadge() {
    $("mistakes-badge").textContent = String(state.mistakes.length);
  }

  function showLoading(msg = "正在載入和合本聖經題庫...") {
    $("loading-text").textContent = msg;
    $("loading-overlay").classList.remove("hidden");
  }

  function hideLoading() {
    $("loading-overlay").classList.add("hidden");
  }

  function switchView(viewName) {
    document.querySelectorAll(".view").forEach((el) => el.classList.remove("active"));
    $(`view-${viewName}`).classList.add("active");

    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewName);
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  async function loadCategory(catId) {
    if (state.cache[catId]) return state.cache[catId];
    const catInfo = state.manifest.categories.find((c) => c.id === catId);
    if (!catInfo) return [];
    const res = await fetch(catInfo.file);
    if (!res.ok) throw new Error(`無法載入題庫檔案：${catInfo.file}`);
    const data = await res.json();
    state.cache[catId] = data;
    return data;
  }

  async function loadAllCategories() {
    if (state.allLoaded) return state.allQuestions;
    showLoading("正在載入全部 10,000 題和合本題庫...");
    try {
      const chunks = await Promise.all(
        state.manifest.categories.map((c) => loadCategory(c.id))
      );
      state.allQuestions = chunks.flat();
      state.allLoaded = true;
      return state.allQuestions;
    } finally {
      hideLoading();
    }
  }

  function getCatName(catId) {
    const found = state.manifest?.categories.find((c) => c.id === catId);
    return found ? found.name : catId;
  }

  function renderHomeStats() {
    const { answered, correct, bestStreak } = state.stats;
    const acc = answered > 0 ? Math.round((correct / answered) * 100) : 0;
    $("stat-answered").textContent = answered.toLocaleString("zh-Hant");
    $("stat-accuracy").textContent = `${acc}%`;
    $("stat-best-streak").textContent = String(bestStreak);
    if (state.manifest) {
      $("stat-total-bank").textContent = state.manifest.totalQuestions.toLocaleString("zh-Hant");
    }
  }

  function renderCategories() {
    const grid = $("category-grid");
    grid.innerHTML = "";
    for (const cat of state.manifest.categories) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "cat-card";
      card.innerHTML = `
        <div>
          <div class="cat-top">
            <span class="cat-name">${cat.name}</span>
            <span class="cat-count">${cat.count.toLocaleString("zh-Hant")} 題</span>
          </div>
          <p class="cat-desc">${cat.desc}（含 ${cat.booksCount} 卷書）</p>
        </div>
        <span class="cat-cta">開始 20 題測驗 →</span>
      `;
      card.addEventListener("click", () => {
        startQuizFromCategory(cat.id, 20);
      });
      grid.appendChild(card);
    }
  }

  async function startQuizFromCategory(catId, count = 20) {
    showLoading(`正在準備「${getCatName(catId)}」題庫...`);
    try {
      const qs = await loadCategory(catId);
      const picked = shuffleArray(qs).slice(0, Math.min(count, qs.length));
      launchQuiz(picked, { mode: "category", catId, count });
    } finally {
      hideLoading();
    }
  }

  async function startCustomQuiz({ count, qtype, testament }) {
    const all = await loadAllCategories();
    let pool = all;
    if (qtype && qtype !== "all") {
      pool = pool.filter((q) => q.type === qtype);
    }
    if (testament && testament !== "all") {
      pool = pool.filter((q) => q.testament === testament);
    }
    if (pool.length === 0) {
      alert("找不到符合條件的題目，請調整篩選條件。");
      return;
    }
    const picked = shuffleArray(pool).slice(0, Math.min(count, pool.length));
    launchQuiz(picked, { mode: "custom", count, qtype, testament });
  }

  function launchQuiz(questions, config) {
    state.quiz = {
      questions,
      index: 0,
      score: 0,
      streak: 0,
      maxStreak: 0,
      answered: false,
      roundMistakes: [],
      lastConfig: config,
    };
    switchView("quiz");
    renderCurrentQuestion();
  }

  function renderCurrentQuestion() {
    const { questions, index, score, streak } = state.quiz;
    const q = questions[index];
    const total = questions.length;

    state.quiz.answered = false;
    $("quiz-cat-label").textContent = getCatName(q.cat);
    $("quiz-type-label").textContent = q.typeLabel;
    $("quiz-progress-text").textContent = `第 ${index + 1} / ${total} 題`;
    $("quiz-streak").textContent = String(streak);
    $("quiz-score").textContent = String(score);

    const pct = Math.round(((index) / total) * 100);
    $("quiz-progress-fill").style.width = `${pct}%`;
    $("quiz-progress-bar").setAttribute("aria-valuenow", String(pct));

    // For book/match questions, hide the exact book name before answering so it doesn't spoil the answer
    if (q.type === "book" || q.type === "match") {
      $("quiz-ref-display").textContent = "作答後揭曉書卷與章節出處";
    } else {
      $("quiz-ref-display").textContent = q.ref;
    }

    $("quiz-question-text").textContent = q.q;
    $("quiz-feedback").classList.add("hidden");

    const optsContainer = $("quiz-options");
    optsContainer.innerHTML = "";
    q.opts.forEach((optText, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option-btn";
      btn.dataset.idx = String(i);
      btn.innerHTML = `
        <span class="option-key">${OPTION_LETTERS[i]}</span>
        <span class="option-text">${escapeHtml(optText)}</span>
      `;
      btn.addEventListener("click", () => handleSelectOption(i));
      optsContainer.appendChild(btn);
    });
  }

  function handleSelectOption(selectedIdx) {
    if (state.quiz.answered) return;
    state.quiz.answered = true;

    const q = state.quiz.questions[state.quiz.index];
    const isCorrect = selectedIdx === q.ans;

    state.stats.answered += 1;
    if (isCorrect) {
      state.quiz.score += 1;
      state.quiz.streak += 1;
      if (state.quiz.streak > state.quiz.maxStreak) {
        state.quiz.maxStreak = state.quiz.streak;
      }
      state.stats.correct += 1;
      if (state.quiz.streak > state.stats.bestStreak) {
        state.stats.bestStreak = state.quiz.streak;
      }
    } else {
      state.quiz.streak = 0;
      state.quiz.roundMistakes.push(q);
      if (!state.mistakes.some((m) => m.id === q.id)) {
        state.mistakes.unshift(q);
        saveMistakes();
      }
    }
    saveStats();
    renderHomeStats();

    // Update live counters
    $("quiz-score").textContent = String(state.quiz.score);
    $("quiz-streak").textContent = String(state.quiz.streak);
    $("quiz-ref-display").textContent = q.ref;

    // Highlight buttons
    const btns = $("quiz-options").querySelectorAll(".option-btn");
    btns.forEach((btn, i) => {
      btn.disabled = true;
      if (i === q.ans) {
        btn.classList.add("is-correct");
      } else if (i === selectedIdx && !isCorrect) {
        btn.classList.add("is-wrong");
      }
    });

    // Show feedback with full CUV verse & reference
    const fbStatus = $("feedback-status");
    if (isCorrect) {
      fbStatus.className = "feedback-header ok";
      fbStatus.textContent = "✓ 答對了！";
    } else {
      fbStatus.className = "feedback-header bad";
      fbStatus.textContent = `✗ 答錯了，正確答案是 ${OPTION_LETTERS[q.ans]}. ${q.opts[q.ans]}`;
    }

    $("feedback-ref").textContent = `聖經出處（和合本）：${q.ref}`;
    $("feedback-verse").textContent = `「${q.verseText}」`;

    const isLast = state.quiz.index === state.quiz.questions.length - 1;
    $("btn-next-question").textContent = isLast ? "查看成績結算 →" : "下一題 (Enter) →";
    $("quiz-feedback").classList.remove("hidden");
  }

  function nextQuestion() {
    if (state.quiz.index < state.quiz.questions.length - 1) {
      state.quiz.index += 1;
      renderCurrentQuestion();
    } else {
      showSummary();
    }
  }

  function showSummary() {
    const { questions, score, maxStreak, roundMistakes } = state.quiz;
    const total = questions.length;
    const acc = total > 0 ? Math.round((score / total) * 100) : 0;

    $("sum-score").textContent = `${score} / ${total}`;
    $("sum-accuracy").textContent = `${acc}%`;
    $("sum-streak").textContent = String(maxStreak);

    const reviewBtn = $("btn-review-round-mistakes");
    if (roundMistakes.length > 0) {
      reviewBtn.classList.remove("hidden");
      reviewBtn.textContent = `複習本輪錯題（${roundMistakes.length} 題）`;
    } else {
      reviewBtn.classList.add("hidden");
    }

    const listEl = $("summary-review-list");
    listEl.innerHTML = "";
    if (roundMistakes.length === 0) {
      listEl.innerHTML = `<div class="bank-item"><p style="margin:0;text-align:center;color:var(--correct-text);font-weight:600;">太棒了！本輪全部答對，無任何錯題。</p></div>`;
    } else {
      const title = document.createElement("h3");
      title.style.margin = "8px 0 4px";
      title.textContent = "本輪錯題與聖經出處對照";
      listEl.appendChild(title);
      roundMistakes.forEach((q) => {
        listEl.appendChild(createBankItemCard(q));
      });
    }

    switchView("summary");
  }

  function createBankItemCard(q, extraActions = null) {
    const el = document.createElement("div");
    el.className = "bank-item";
    const optsHtml = q.opts
      .map(
        (opt, i) =>
          `<div class="bank-opt ${i === q.ans ? "is-ans" : ""}">${OPTION_LETTERS[i]}. ${escapeHtml(opt)}</div>`
      )
      .join("");

    el.innerHTML = `
      <div class="bank-item-header">
        <div class="bank-item-tags">
          <span class="pill pill-cat">${escapeHtml(getCatName(q.cat))}</span>
          <span class="pill pill-type">${escapeHtml(q.typeLabel)}</span>
          <span class="pill">出處：${escapeHtml(q.ref)}</span>
        </div>
        <div class="bank-item-actions"></div>
      </div>
      <p class="bank-item-q">${escapeHtml(q.q)}</p>
      <div class="bank-item-opts">${optsHtml}</div>
      <div class="bank-item-verse"><strong>和合本經文（${escapeHtml(q.ref)}）：</strong>「${escapeHtml(q.verseText)}」</div>
    `;

    if (extraActions) {
      el.querySelector(".bank-item-actions").appendChild(extraActions);
    }
    return el;
  }

  // Explorer
  async function openExplorer() {
    switchView("explorer");
    const all = await loadAllCategories();
    populateExplorerFilters(all);
    applyExplorerFilters();
  }

  function populateExplorerFilters(all) {
    const catSelect = $("exp-cat");
    if (catSelect.options.length <= 1) {
      for (const c of state.manifest.categories) {
        const opt = document.createElement("option");
        opt.value = c.id;
        opt.textContent = `${c.name}（${c.count.toLocaleString("zh-Hant")} 題）`;
        catSelect.appendChild(opt);
      }
    }

    const bookSelect = $("exp-book");
    if (bookSelect.options.length <= 1) {
      const seen = [];
      for (const q of all) {
        if (!seen.includes(q.book)) seen.push(q.book);
      }
      for (const b of seen) {
        const opt = document.createElement("option");
        opt.value = b;
        opt.textContent = b;
        bookSelect.appendChild(opt);
      }
    }
  }

  function applyExplorerFilters() {
    const catVal = $("exp-cat").value;
    const bookVal = $("exp-book").value;
    const typeVal = $("exp-type").value;
    const kw = $("exp-search").value.trim().toLowerCase();

    let res = state.allQuestions;
    if (catVal !== "all") res = res.filter((q) => q.cat === catVal);
    if (bookVal !== "all") res = res.filter((q) => q.book === bookVal);
    if (typeVal !== "all") res = res.filter((q) => q.type === typeVal);
    if (kw) {
      res = res.filter(
        (q) =>
          q.ref.toLowerCase().includes(kw) ||
          q.verseText.toLowerCase().includes(kw) ||
          q.q.toLowerCase().includes(kw) ||
          q.opts.some((o) => o.toLowerCase().includes(kw))
      );
    }

    state.explorer.filtered = res;
    state.explorer.page = 1;
    renderExplorerPage();
  }

  function renderExplorerPage() {
    const { filtered, page } = state.explorer;
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const safePage = Math.min(Math.max(1, page), totalPages);
    state.explorer.page = safePage;

    $("exp-result-count").textContent = `共找到 ${filtered.length.toLocaleString("zh-Hant")} 題`;
    $("exp-page-info").textContent = `第 ${safePage} / ${totalPages} 頁`;
    $("exp-prev").disabled = safePage <= 1;
    $("exp-next").disabled = safePage >= totalPages;

    const listEl = $("exp-list");
    listEl.innerHTML = "";
    const slice = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
    if (slice.length === 0) {
      listEl.innerHTML = `<div class="bank-item"><p style="margin:0;color:var(--text-muted);">沒有符合篩選條件的題目。</p></div>`;
      return;
    }
    slice.forEach((q) => {
      listEl.appendChild(createBankItemCard(q));
    });
  }

  // Mistakes Notebook
  function openMistakes() {
    switchView("mistakes");
    renderMistakesList();
  }

  function renderMistakesList() {
    const listEl = $("mistakes-list");
    listEl.innerHTML = "";
    if (state.mistakes.length === 0) {
      listEl.innerHTML = `<div class="bank-item"><p style="margin:0;color:var(--text-muted);">目前沒有錯題紀錄。答錯的題目會自動收錄於此方便複習。</p></div>`;
      $("btn-start-mistakes-quiz").disabled = true;
      return;
    }
    $("btn-start-mistakes-quiz").disabled = false;
    state.mistakes.forEach((q) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-outline btn-sm";
      btn.textContent = "標記已學會";
      btn.addEventListener("click", () => {
        state.mistakes = state.mistakes.filter((m) => m.id !== q.id);
        saveMistakes();
        renderMistakesList();
      });
      listEl.appendChild(createBankItemCard(q, btn));
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function bindEvents() {
    $("nav-home-brand").addEventListener("click", () => switchView("home"));
    $("nav-home").addEventListener("click", () => switchView("home"));
    $("nav-explorer").addEventListener("click", openExplorer);
    $("nav-mistakes").addEventListener("click", openMistakes);

    $("btn-quick-10").addEventListener("click", () =>
      startCustomQuiz({ count: 10, qtype: "all", testament: "all" })
    );
    $("btn-random-25").addEventListener("click", () =>
      startCustomQuiz({ count: 25, qtype: "all", testament: "all" })
    );
    $("btn-open-explorer").addEventListener("click", openExplorer);

    $("btn-start-custom").addEventListener("click", () => {
      const count = parseInt($("select-count").value, 10) || 20;
      const qtype = $("select-qtype").value;
      const testament = $("select-testament").value;
      startCustomQuiz({ count, qtype, testament });
    });

    $("btn-quit-quiz").addEventListener("click", () => switchView("home"));
    $("btn-next-question").addEventListener("click", nextQuestion);

    $("btn-summary-home").addEventListener("click", () => switchView("home"));
    $("btn-retry-same").addEventListener("click", () => {
      const cfg = state.quiz.lastConfig;
      if (!cfg) {
        switchView("home");
      } else if (cfg.mode === "category") {
        startQuizFromCategory(cfg.catId, cfg.count);
      } else if (cfg.mode === "custom") {
        startCustomQuiz(cfg);
      } else {
        startCustomQuiz({ count: 20, qtype: "all", testament: "all" });
      }
    });
    $("btn-review-round-mistakes").addEventListener("click", () => {
      if (state.quiz.roundMistakes.length > 0) {
        launchQuiz(shuffleArray(state.quiz.roundMistakes), { mode: "mistakes" });
      }
    });

    // Explorer filters
    $("exp-cat").addEventListener("change", applyExplorerFilters);
    $("exp-book").addEventListener("change", applyExplorerFilters);
    $("exp-type").addEventListener("change", applyExplorerFilters);
    let searchTimer = null;
    $("exp-search").addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(applyExplorerFilters, 220);
    });
    $("exp-prev").addEventListener("click", () => {
      state.explorer.page -= 1;
      renderExplorerPage();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    $("exp-next").addEventListener("click", () => {
      state.explorer.page += 1;
      renderExplorerPage();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    $("btn-quiz-filtered").addEventListener("click", () => {
      const filtered = state.explorer.filtered;
      if (filtered.length === 0) {
        alert("目前沒有可出題的篩選結果。");
        return;
      }
      const picked = shuffleArray(filtered).slice(0, Math.min(20, filtered.length));
      launchQuiz(picked, { mode: "filtered" });
    });

    // Mistakes toolbar
    $("btn-start-mistakes-quiz").addEventListener("click", () => {
      if (state.mistakes.length > 0) {
        launchQuiz(shuffleArray(state.mistakes), { mode: "mistakes" });
      }
    });
    $("btn-clear-mistakes").addEventListener("click", () => {
      if (state.mistakes.length > 0 && confirm("確定要清空所有錯題紀錄嗎？")) {
        state.mistakes = [];
        saveMistakes();
        renderMistakesList();
      }
    });

    // Keyboard shortcuts in Quiz Arena
    document.addEventListener("keydown", (e) => {
      if (!$("view-quiz").classList.contains("active")) return;
      const keyMap = { "1": 0, "2": 1, "3": 2, "4": 3, a: 0, b: 1, c: 2, d: 3 };
      const k = e.key.toLowerCase();
      if (!state.quiz.answered && k in keyMap) {
        e.preventDefault();
        handleSelectOption(keyMap[k]);
      } else if (state.quiz.answered && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        nextQuestion();
      }
    });
  }

  async function init() {
    bindEvents();
    updateMistakesBadge();
    try {
      const res = await fetch("data/manifest.json");
      if (!res.ok) throw new Error("無法讀取題庫設定檔");
      state.manifest = await res.json();
      renderHomeStats();
      renderCategories();
    } catch (err) {
      alert(`初始化失敗：${err.message}`);
    }
  }

  init();
})();
