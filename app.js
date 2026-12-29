(() => {
  "use strict";

  const STORAGE_STATS_KEY = "bible_school_stats_v1";
  const STORAGE_MISTAKES_KEY = "bible_school_mistakes_v1";
  const OPTION_LETTERS = ["A", "B", "C", "D"];
  const LEVEL_NAMES = { easy: "初級", medium: "中級", hard: "高級" };
  const PAGE_SIZE = 20;

  const state = {
    manifest: null,
    cache: {},
    allLoaded: false,
    allQuestions: [],
    stats: loadStats(),
    mistakes: loadMistakes(),
    quiz: {
      mode: "fixed", // "fixed" | "auto"
      questions: [],
      pools: { easy: [], medium: [], hard: [] },
      adaptiveLevel: "easy",
      adaptiveCorrectStreak: 0,
      adaptiveWrongStreak: 0,
      totalTarget: 10,
      index: 0,
      score: 0,
      streak: 0,
      maxStreak: 0,
      answered: false,
      roundMistakes: [],
      lastConfig: null,
      qTimeout: 15,
      qTimerId: null,
      qTimeLeft: 0,
      autoNextTimerId: null,
      paused: false,
    },
    compete: {
      active: false,
      teams: [],
      activeTeamIdx: 0,
      turnMode: "rotate",
      levelMode: "easy",
      adaptiveLevel: "easy",
      adaptiveCorrectStreak: 0,
      adaptiveWrongStreak: 0,
      pools: { easy: [], medium: [], hard: [] },
      mixedPool: [],
      currentQ: null,
      qIndex: 0,
      answered: false,
      timeLeft: 120,
      timerId: null,
      qTimeout: 15,
      qTimerId: null,
      qTimeLeft: 0,
      autoNextTimerId: null,
      paused: false,
    },
    explorer: {
      filtered: [],
      page: 1,
    },
    host: {
      recognition: null,
      listeningMode: null,
    },
  };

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
    stopSpeech();
    stopListening();
    stopQuestionTimer("quiz");
    stopQuestionTimer("compete");
    stopAutoNext("quiz");
    stopAutoNext("compete");
    state.quiz.paused = false;
    state.compete.paused = false;
    $("quiz-paused-card")?.classList.add("hidden");
    $("quiz-card")?.classList.remove("hidden", "is-paused");
    $("quiz-host-bar")?.classList.remove("hidden");
    if ($("btn-pause-quiz")) {
      $("btn-pause-quiz").textContent = "⏸ 暫停";
      $("btn-pause-quiz").classList.remove("btn-primary");
      $("btn-pause-quiz").classList.add("btn-outline");
    }
    $("comp-paused-card")?.classList.add("hidden");
    $("comp-question-card")?.classList.remove("is-paused");
    if ($("btn-pause-comp")) {
      $("btn-pause-comp").textContent = "⏸ 暫停";
      $("btn-pause-comp").classList.remove("btn-primary");
      $("btn-pause-comp").classList.add("btn-outline");
    }
    if (viewName !== "compete" && state.compete.timerId) {
      clearInterval(state.compete.timerId);
      state.compete.timerId = null;
      state.compete.active = false;
    }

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

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ==================== VIRTUAL HOST (TTS + STT) & QUESTION TIMER ====================
  function cleanTextForSpeech(text) {
    return String(text)
      .replace(/(\d+)\s*:\s*(\d+)/g, "$1章$2節")
      .replace(/（　+）/g, "空格")
      .replace(/＿+/g, "下一句是什麼")
      .replace(/[「」『』]/g, "");
  }

  function playWarningBeep() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      [0, 0.18].forEach((offset) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.14, ctx.currentTime + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + offset + 0.13);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + offset);
        osc.stop(ctx.currentTime + offset + 0.14);
      });
    } catch (_) {}
  }

  function stopQuestionTimer(mode = "quiz") {
    const target = mode === "compete" ? state.compete : state.quiz;
    if (target.qTimerId) {
      clearInterval(target.qTimerId);
      target.qTimerId = null;
    }
    const box = mode === "compete" ? $("comp-qtimer-box") : $("quiz-qtimer-box");
    box?.classList.remove("is-warning");
  }

  function startQuestionTimer(mode = "quiz", seconds = 0) {
    stopQuestionTimer(mode);
    const box = mode === "compete" ? $("comp-qtimer-box") : $("quiz-qtimer-box");
    const numEl = mode === "compete" ? $("comp-qtimer") : $("quiz-qtimer");
    if (!seconds || seconds <= 0) {
      box?.classList.add("hidden");
      return;
    }
    const target = mode === "compete" ? state.compete : state.quiz;
    target.qTimeLeft = seconds;
    if (numEl) numEl.textContent = String(seconds);
    box?.classList.remove("hidden");
    box?.classList.toggle("is-warning", seconds <= 5);

    target.qTimerId = setInterval(() => {
      if (target.answered || target.paused || (mode === "compete" && !state.compete.active)) {
        stopQuestionTimer(mode);
        return;
      }
      target.qTimeLeft -= 1;
      if (numEl) numEl.textContent = String(Math.max(0, target.qTimeLeft));
      if (target.qTimeLeft === 5) {
        box?.classList.add("is-warning");
        playWarningBeep();
        setHostStatus(mode, "⚠️ 剩餘 5 秒！請盡快作答！");
      }
      if (target.qTimeLeft <= 0) {
        stopQuestionTimer(mode);
        stopListening();
        if (mode === "compete") {
          handleCompeteAnswer(-1, true);
        } else {
          handleSelectOption(-1, true);
        }
      }
    }, 1000);
  }

  let speechStartTimerId = null;
  let speechEndTimerId = null;
  let speechGen = 0;

  function stopSpeech() {
    speechGen += 1;
    if (speechStartTimerId) {
      clearTimeout(speechStartTimerId);
      speechStartTimerId = null;
    }
    if (speechEndTimerId) {
      clearTimeout(speechEndTimerId);
      speechEndTimerId = null;
    }
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    $("host-avatar-quiz")?.classList.remove("is-speaking");
    $("host-avatar-comp")?.classList.remove("is-speaking");
  }

  function speakText(text, mode = "quiz", onFinished = null) {
    if (!("speechSynthesis" in window)) {
      setHostStatus(mode, "此瀏覽器不支援語音朗讀功能。");
      if (onFinished) onFinished();
      return;
    }
    stopSpeech();
    const myGen = speechGen;
    const cleaned = cleanTextForSpeech(text);
    const utter = new SpeechSynthesisUtterance(cleaned);
    utter.lang = "zh-TW";
    const rate = parseFloat($("select-tts-rate")?.value || "1") || 1;
    utter.rate = rate;

    const voices = window.speechSynthesis.getVoices();
    const zhVoice =
      voices.find((v) => v.lang.toLowerCase().includes("zh-tw")) ||
      voices.find((v) => v.lang.toLowerCase().includes("zh"));
    if (zhVoice) utter.voice = zhVoice;

    const avatar = mode === "compete" ? $("host-avatar-comp") : $("host-avatar-quiz");
    let finished = false;
    let started = false;
    const done = () => {
      if (finished || myGen !== speechGen) return;
      finished = true;
      if (speechStartTimerId) {
        clearTimeout(speechStartTimerId);
        speechStartTimerId = null;
      }
      if (speechEndTimerId) {
        clearTimeout(speechEndTimerId);
        speechEndTimerId = null;
      }
      avatar?.classList.remove("is-speaking");
      if (onFinished) onFinished();
    };

    utter.onstart = () => {
      if (myGen !== speechGen) return;
      started = true;
      if (speechStartTimerId) {
        clearTimeout(speechStartTimerId);
        speechStartTimerId = null;
      }
      avatar?.classList.add("is-speaking");
    };
    utter.onend = done;
    utter.onerror = done;

    // Fallback if browser speechSynthesis never starts (e.g. muted/no TTS engine)
    speechStartTimerId = setTimeout(() => {
      if (!started && myGen === speechGen) done();
    }, 1200);

    // Safety fallback if onend never fires, without interrupting active speech
    const scheduleEndFallback = (delayMs, totalWaited = 0) => {
      speechEndTimerId = setTimeout(() => {
        if (finished || myGen !== speechGen) return;
        if (started && window.speechSynthesis.speaking && totalWaited < 60000) {
          scheduleEndFallback(2000, totalWaited + 2000);
          return;
        }
        done();
      }, delayMs);
    };
    const initialMaxMs = Math.max(15000, Math.round((cleaned.length * 450) / rate));
    scheduleEndFallback(initialMaxMs, initialMaxMs);

    window.speechSynthesis.speak(utter);
  }

  function speakQuestion(q, mode = "quiz", autoListenAfter = false) {
    if (!q) return;
    const optsSpeech = q.opts
      .map((o, i) => `選項 ${OPTION_LETTERS[i]}，${o}`)
      .join("。");
    speakText(`${q.q}。${optsSpeech}`, mode, () => {
      const target = mode === "compete" ? state.compete : state.quiz;
      if (target.answered || target.paused) return;
      if (mode === "compete" && !state.compete.active) return;
      if (target.qTimeout > 0 && !target.qTimerId) {
        startQuestionTimer(mode, target.qTimeout);
      }
      if (autoListenAfter) {
        // Brief 180ms buffer after option D finishes so mic does not pick up speaker tail
        setTimeout(() => {
          if (!target.answered && !target.paused && (mode !== "compete" || state.compete.active)) {
            startListening(mode);
          }
        }, 180);
      }
    });
  }

  function setHostStatus(mode, msg) {
    const el = mode === "compete" ? $("host-status-comp") : $("host-status-quiz");
    if (el) el.textContent = msg;
  }

  function stopListening() {
    if (state.host.recognition) {
      try {
        state.host.recognition.stop();
      } catch (_) {}
      state.host.recognition = null;
    }
    state.host.listeningMode = null;
    $("host-avatar-quiz")?.classList.remove("is-listening");
    $("host-avatar-comp")?.classList.remove("is-listening");
    if ($("btn-listen-quiz")) $("btn-listen-quiz").textContent = "🎤 聽答案";
    if ($("btn-listen-comp")) $("btn-listen-comp").textContent = "🎤 聽答案";
  }

  function stopAutoNext(mode = "quiz") {
    const target = mode === "compete" ? state.compete : state.quiz;
    if (target.autoNextTimerId) {
      clearTimeout(target.autoNextTimerId);
      target.autoNextTimerId = null;
    }
  }

  function scheduleAutoNext(mode = "quiz", delayMs = 1600) {
    stopAutoNext(mode);
    const target = mode === "compete" ? state.compete : state.quiz;
    if (target.paused) return;
    target.autoNextTimerId = setTimeout(() => {
      target.autoNextTimerId = null;
      if (target.paused) return;
      if (mode === "compete") {
        if (state.compete.active && state.compete.answered) {
          nextCompeteQuestion();
        }
      } else {
        if ($("view-quiz").classList.contains("active") && state.quiz.answered) {
          nextQuestion();
        }
      }
    }, delayMs);
  }

  function matchSpokenAnswer(transcript, opts) {
    const raw = transcript.trim().toLowerCase();
    const t = raw.replace(/[，。！？、：「」『』\s,.!?]/g, "");
    if (!t) return -1;

    // 1. Direct letters, Chinese homophones for A/B/C/D, numbers 1-4, and ordinal phrases
    const cues = [
      { idx: 0, re: /^(?:a|ei|欸|誒|诶|唉|甲|1|一|壹)$|選項[a1一]|選[a1一]|答案[a1一]|第[1一壹]個?|1號|一號/ },
      { idx: 1, re: /^(?:b|逼|比|幣|鼻|彼|乙|2|二|兩|貳)$|選項[b2二]|選[b2二兩]|答案[b2二兩]|第[2二兩貳]個?|2號|二號/ },
      { idx: 2, re: /^(?:c|西|吸|希|喜|悉|丙|3|三|參)$|選項[c3三]|選[c3三]|答案[c3三]|第[3三參]個?|3號|三號/ },
      { idx: 3, re: /^(?:d|低|滴|弟|帝|丁|4|四|肆)$|選項[d4四]|選[d4四]|答案[d4四]|第[4四肆]個?|4號|四號/ },
    ];
    for (const c of cues) {
      if (c.re.test(t)) return c.idx;
    }

    // 2. Exact / substring match against option text
    const cleanOpts = opts.map((o) =>
      o.replace(/[，。！？、：「」『』\s（()）]/g, "").toLowerCase()
    );
    for (let i = 0; i < cleanOpts.length; i++) {
      if (cleanOpts[i] && (cleanOpts[i].includes(t) || (t.length >= 2 && t.includes(cleanOpts[i])))) {
        return i;
      }
    }

    // 3. Character-overlap similarity for partial/noisy Chinese speech recognition
    if (t.length >= 2) {
      const tChars = new Set(t.split(""));
      const scores = cleanOpts.map((opt) => {
        if (!opt) return 0;
        let overlap = 0;
        for (const ch of tChars) {
          if (opt.includes(ch)) overlap += 1;
        }
        return overlap / Math.min(opt.length, Math.max(t.length, 2));
      });
      const maxScore = Math.max(...scores);
      const bestIdx = scores.indexOf(maxScore);
      const tieCount = scores.filter((s) => s === maxScore).length;
      if (maxScore >= 0.5 && tieCount === 1) {
        return bestIdx;
      }
    }

    return -1;
  }

  function startListening(mode = "quiz", isRetry = false) {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      setHostStatus(mode, "此瀏覽器不支援語音辨識（建議使用 Chrome / Edge），請直接點選選項。");
      return;
    }

    if (!isRetry && state.host.listeningMode === mode) {
      stopListening();
      setHostStatus(mode, "已停止語音聆聽。");
      return;
    }

    stopSpeech();
    stopListening();

    const rec = new SpeechRec();
    rec.lang = "zh-TW";
    rec.interimResults = true;
    rec.maxAlternatives = 5;

    state.host.recognition = rec;
    state.host.listeningMode = mode;

    const avatar = mode === "compete" ? $("host-avatar-comp") : $("host-avatar-quiz");
    const btn = mode === "compete" ? $("btn-listen-comp") : $("btn-listen-quiz");
    avatar?.classList.add("is-listening");
    if (btn) btn.textContent = "⏹ 停止聆聽";
    setHostStatus(mode, "🎤 正在聆聽（請說 1/2/3/4、第一個～第四個、A/B/C/D 或答案內容）...");

    rec.onresult = (event) => {
      const target = mode === "compete" ? state.compete : state.quiz;
      if (target.answered) {
        stopListening();
        return;
      }
      const q = mode === "compete"
        ? state.compete.currentQ
        : state.quiz.questions[state.quiz.index];
      if (!q) return;

      const lastResult = event.results[event.results.length - 1];
      const candidates = Array.from(lastResult).map((r) => r.transcript);

      let matchedIdx = -1;
      let matchedText = candidates[0];
      for (const transcript of candidates) {
        matchedIdx = matchSpokenAnswer(transcript, q.opts);
        if (matchedIdx !== -1) {
          matchedText = transcript;
          break;
        }
      }

      if (matchedIdx !== -1) {
        setHostStatus(mode, `✓ 聽到「${matchedText}」，已選擇 ${OPTION_LETTERS[matchedIdx]}`);
        stopListening();
        if (mode === "compete") {
          handleCompeteAnswer(matchedIdx);
        } else {
          handleSelectOption(matchedIdx);
        }
      } else if (lastResult.isFinal) {
        setHostStatus(mode, `聽到「${candidates[0]}」，無法辨識，請說 1–4 或直接點選。`);
        stopListening();
      } else {
        setHostStatus(mode, `🎤 辨識中：「${candidates[0]}」...`);
      }
    };

    rec.onerror = (e) => {
      const target = mode === "compete" ? state.compete : state.quiz;
      if (e.error === "no-speech" && !target.answered && (target.qTimeout === 0 || target.qTimeLeft > 2)) {
        stopListening();
        setHostStatus(mode, "🎤 沒聽清楚，請繼續說出 1–4、A–D 或答案內容...");
        setTimeout(() => {
          if (!target.answered && (mode !== "compete" || state.compete.active)) {
            startListening(mode, true);
          }
        }, 150);
        return;
      }
      setHostStatus(mode, `語音辨識未成功（${e.error === "not-allowed" ? "未授予麥克風權限" : e.error}），請直接點選選項。`);
      stopListening();
    };

    rec.onend = () => {
      if (state.host.listeningMode === mode) {
        stopListening();
      }
    };

    try {
      rec.start();
    } catch (err) {
      setHostStatus(mode, "無法啟動麥克風，請確認權限設定。");
      stopListening();
    }
  }

  // ==================== HOME & STATS ====================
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
        <span class="cat-cta">開始分級測驗 →</span>
      `;
      card.addEventListener("click", () => {
        const level = $("select-level").value || "auto";
        const count = parseInt($("select-count").value, 10) || 20;
        const qTimeout = parseInt($("select-q-timeout")?.value ?? "15", 10);
        startQuizFromCategory(cat.id, count, level, qTimeout);
      });
      grid.appendChild(card);
    }
  }

  // ==================== QUIZ MODE (FIXED & AUTO ADAPTIVE) ====================
  function buildPools(pool) {
    return {
      easy: shuffleArray(pool.filter((q) => q.level === "easy")),
      medium: shuffleArray(pool.filter((q) => q.level === "medium")),
      hard: shuffleArray(pool.filter((q) => q.level === "hard")),
    };
  }

  function popAdaptiveQuestion(pools, preferredLevel) {
    if (pools[preferredLevel] && pools[preferredLevel].length > 0) {
      return pools[preferredLevel].pop();
    }
    for (const fallback of ["easy", "medium", "hard"]) {
      if (pools[fallback] && pools[fallback].length > 0) {
        return pools[fallback].pop();
      }
    }
    return null;
  }

  async function startQuizFromCategory(catId, count = 20, level = "auto", qTimeout = 15) {
    showLoading(`正在準備「${getCatName(catId)}」題庫...`);
    try {
      const qs = await loadCategory(catId);
      launchQuizWithPool(qs, { mode: "category", catId, count, level, qTimeout });
    } finally {
      hideLoading();
    }
  }

  async function startCustomQuiz({ count, qtype, testament, level, qTimeout = 15 }) {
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
    launchQuizWithPool(pool, { mode: "custom", count, qtype, testament, level, qTimeout });
  }

  function launchQuizWithPool(pool, config) {
    const level = config.level || "auto";
    const count = config.count || 20;
    const qTimeout = config.qTimeout ?? 15;

    if (level === "auto") {
      const pools = buildPools(pool);
      const firstQ = popAdaptiveQuestion(pools, "easy");
      if (!firstQ) {
        alert("題庫數量不足，無法開始測驗。");
        return;
      }
      const actualTotal = Math.min(count, pool.length);
      state.quiz = {
        mode: "auto",
        questions: [firstQ],
        pools,
        adaptiveLevel: firstQ.level || "easy",
        adaptiveCorrectStreak: 0,
        adaptiveWrongStreak: 0,
        totalTarget: actualTotal,
        index: 0,
        score: 0,
        streak: 0,
        maxStreak: 0,
        answered: false,
        roundMistakes: [],
        lastConfig: config,
        qTimeout,
        qTimerId: null,
        qTimeLeft: 0,
      };
      if ($("home-auto-tts") && $("toggle-tts-quiz")) {
        $("toggle-tts-quiz").checked = $("home-auto-tts").checked;
      }
      if ($("home-auto-next") && $("toggle-autonext-quiz")) {
        $("toggle-autonext-quiz").checked = $("home-auto-next").checked;
      }
      switchView("quiz");
      renderCurrentQuestion("自動分級已啟動：由「初級」開始，連續答對將自動升級");
    } else {
      let filtered = level === "all" ? pool : pool.filter((q) => q.level === level);
      if (filtered.length === 0) filtered = pool;
      const picked = shuffleArray(filtered).slice(0, Math.min(count, filtered.length));
      launchFixedQuiz(picked, config);
    }
  }

  function launchFixedQuiz(questions, config) {
    const qTimeout = config?.qTimeout ?? 15;
    state.quiz = {
      mode: "fixed",
      questions,
      pools: { easy: [], medium: [], hard: [] },
      adaptiveLevel: "easy",
      adaptiveCorrectStreak: 0,
      adaptiveWrongStreak: 0,
      totalTarget: questions.length,
      index: 0,
      score: 0,
      streak: 0,
      maxStreak: 0,
      answered: false,
      roundMistakes: [],
      lastConfig: config,
      qTimeout,
      qTimerId: null,
      qTimeLeft: 0,
    };
    if ($("home-auto-tts") && $("toggle-tts-quiz")) {
      $("toggle-tts-quiz").checked = $("home-auto-tts").checked;
    }
    if ($("home-auto-next") && $("toggle-autonext-quiz")) {
      $("toggle-autonext-quiz").checked = $("home-auto-next").checked;
    }
    switchView("quiz");
    renderCurrentQuestion("");
  }

  function applyLevelBadge(el, level) {
    const lvl = level || "medium";
    el.textContent = LEVEL_NAMES[lvl] || "中級";
    el.className = `pill pill-level level-${lvl}`;
  }

  function renderCurrentQuestion(adaptiveMessage = "") {
    const { questions, index, score, streak, totalTarget, mode } = state.quiz;
    const q = questions[index];

    state.quiz.answered = false;
    $("quiz-cat-label").textContent = getCatName(q.cat);
    applyLevelBadge($("quiz-level-label"), q.level);
    $("quiz-type-label").textContent = q.typeLabel;
    $("quiz-progress-text").textContent = `第 ${index + 1} / ${totalTarget} 題`;
    $("quiz-streak").textContent = String(streak);
    $("quiz-score").textContent = String(score);

    const noteEl = $("adaptive-note");
    if (mode === "auto") {
      noteEl.classList.remove("hidden");
      noteEl.textContent = adaptiveMessage || `自動分級模式・目前：${LEVEL_NAMES[state.quiz.adaptiveLevel]}`;
    } else {
      noteEl.classList.add("hidden");
    }

    const pct = Math.round((index / totalTarget) * 100);
    $("quiz-progress-fill").style.width = `${pct}%`;
    $("quiz-progress-bar").setAttribute("aria-valuenow", String(pct));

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

    if ($("toggle-tts-quiz")?.checked) {
      stopQuestionTimer("quiz");
      if (state.quiz.qTimeout > 0) {
        $("quiz-qtimer-box")?.classList.remove("hidden");
        $("quiz-qtimer").textContent = String(state.quiz.qTimeout);
      } else {
        $("quiz-qtimer-box")?.classList.add("hidden");
      }
      setHostStatus("quiz", "🔊 虛擬主持人正在讀題，讀完後將自動開啟麥克風聽答案...");
      speakQuestion(q, "quiz", true);
    } else {
      startQuestionTimer("quiz", state.quiz.qTimeout);
    }
  }

  function updateAdaptiveLevel(stateObj, isCorrect) {
    let msg = "";
    if (isCorrect) {
      stateObj.adaptiveCorrectStreak += 1;
      stateObj.adaptiveWrongStreak = 0;
      if (stateObj.adaptiveCorrectStreak >= 2) {
        if (stateObj.adaptiveLevel === "easy") {
          stateObj.adaptiveLevel = "medium";
          stateObj.adaptiveCorrectStreak = 0;
          msg = "✨ 連續答對！難度自動升級至「中級」";
        } else if (stateObj.adaptiveLevel === "medium") {
          stateObj.adaptiveLevel = "hard";
          stateObj.adaptiveCorrectStreak = 0;
          msg = "🔥 連續答對！難度自動升級至「高級」";
        }
      }
    } else {
      stateObj.adaptiveWrongStreak += 1;
      stateObj.adaptiveCorrectStreak = 0;
      if (stateObj.adaptiveWrongStreak >= 2) {
        if (stateObj.adaptiveLevel === "hard") {
          stateObj.adaptiveLevel = "medium";
          stateObj.adaptiveWrongStreak = 0;
          msg = "💡 自動調整難度為「中級」";
        } else if (stateObj.adaptiveLevel === "medium") {
          stateObj.adaptiveLevel = "easy";
          stateObj.adaptiveWrongStreak = 0;
          msg = "💡 自動調整難度為「初級」穩固基礎";
        }
      }
    }
    return msg;
  }

  function handleSelectOption(selectedIdx, isTimeout = false) {
    if (state.quiz.answered) return;
    state.quiz.answered = true;
    stopQuestionTimer("quiz");
    stopListening();

    const q = state.quiz.questions[state.quiz.index];
    const isCorrect = !isTimeout && selectedIdx === q.ans;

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

    let adaptiveMsg = "";
    if (state.quiz.mode === "auto") {
      adaptiveMsg = updateAdaptiveLevel(state.quiz, isCorrect);
      state.quiz.nextAdaptiveMsg = adaptiveMsg;
    }

    $("quiz-score").textContent = String(state.quiz.score);
    $("quiz-streak").textContent = String(state.quiz.streak);
    $("quiz-ref-display").textContent = q.ref;

    const btns = $("quiz-options").querySelectorAll(".option-btn");
    btns.forEach((btn, i) => {
      btn.disabled = true;
      if (i === q.ans) {
        btn.classList.add("is-correct");
      } else if (i === selectedIdx && !isCorrect) {
        btn.classList.add("is-wrong");
      }
    });

    const fbStatus = $("feedback-status");
    if (isCorrect) {
      fbStatus.className = "feedback-header ok";
      fbStatus.textContent = "✓ 答對了！" + (adaptiveMsg ? `（${adaptiveMsg}）` : "");
    } else if (isTimeout) {
      fbStatus.className = "feedback-header bad";
      fbStatus.textContent = `⏰ 作答時間到！算答錯，正確答案是 ${OPTION_LETTERS[q.ans]}. ${q.opts[q.ans]}`;
    } else {
      fbStatus.className = "feedback-header bad";
      fbStatus.textContent = `✗ 答錯了，正確答案是 ${OPTION_LETTERS[q.ans]}. ${q.opts[q.ans]}`;
    }

    $("feedback-ref").textContent = `聖經出處（和合本）：${q.ref}`;
    $("feedback-verse").textContent = `「${q.verseText}」`;

    const isLast = state.quiz.index >= state.quiz.totalTarget - 1;
    $("btn-next-question").textContent = isLast ? "查看成績結算 →" : "下一題 (Enter) →";
    $("quiz-feedback").classList.remove("hidden");

    const autoNext = $("toggle-autonext-quiz")?.checked;
    if ($("toggle-tts-quiz")?.checked) {
      const announce = isCorrect
        ? `答對了！聖經出處是 ${q.ref}。`
        : isTimeout
        ? `作答時間到，算答錯。正確答案是 ${OPTION_LETTERS[q.ans]}，${q.opts[q.ans]}。聖經出處是 ${q.ref}。`
        : `答錯了，正確答案是 ${OPTION_LETTERS[q.ans]}，${q.opts[q.ans]}。聖經出處是 ${q.ref}。`;
      speakText(announce, "quiz", () => {
        if (autoNext) scheduleAutoNext("quiz", 600);
      });
    } else if (autoNext) {
      scheduleAutoNext("quiz", 1400);
    }
  }

  function nextQuestion() {
    stopAutoNext("quiz");
    stopSpeech();
    if (state.quiz.index < state.quiz.totalTarget - 1) {
      if (state.quiz.mode === "auto") {
        const nextQ = popAdaptiveQuestion(state.quiz.pools, state.quiz.adaptiveLevel);
        if (!nextQ) {
          showSummary();
          return;
        }
        state.quiz.questions.push(nextQ);
      }
      state.quiz.index += 1;
      renderCurrentQuestion(state.quiz.nextAdaptiveMsg || "");
      state.quiz.nextAdaptiveMsg = "";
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

  // ==================== COMPETITION MODE ====================
  function renderTeamNameInputs() {
    const count = parseInt($("comp-team-count").value, 10) || 2;
    const container = $("comp-team-names");
    const existing = Array.from(container.querySelectorAll("input")).map((inp) => inp.value);
    container.innerHTML = "";
    const defaultNames = ["第一組", "第二組", "第三組", "第四組", "第五組", "第六組", "第七組", "第八組"];
    for (let i = 0; i < count; i++) {
      const inp = document.createElement("input");
      inp.type = "text";
      inp.className = "form-input";
      inp.value = existing[i] || defaultNames[i];
      inp.placeholder = defaultNames[i];
      inp.maxLength = 16;
      container.appendChild(inp);
    }
  }

  function gcd(a, b) {
    a = Math.abs(a);
    b = Math.abs(b);
    while (b) {
      const t = b;
      b = a % b;
      a = t;
    }
    return a || 1;
  }

  function buildShuffledRatioCycle(ePct, mPct, hPct) {
    const g = gcd(gcd(ePct, mPct), hPct);
    const eCount = Math.round(ePct / g);
    const mCount = Math.round(mPct / g);
    const hCount = Math.round(hPct / g);
    const cycle = [];
    for (let i = 0; i < eCount; i++) cycle.push("easy");
    for (let i = 0; i < mCount; i++) cycle.push("medium");
    for (let i = 0; i < hCount; i++) cycle.push("hard");
    return shuffleArray(cycle);
  }

  function getCompRatioValues() {
    const e = Math.max(0, Math.min(100, parseInt($("comp-ratio-easy")?.value || "0", 10) || 0));
    const m = Math.max(0, Math.min(100, parseInt($("comp-ratio-medium")?.value || "0", 10) || 0));
    const h = Math.max(0, Math.min(100, parseInt($("comp-ratio-hard")?.value || "0", 10) || 0));
    return { easy: e, medium: m, hard: h, sum: e + m + h };
  }

  function updateRatioSummaryUI() {
    const box = $("comp-ratio-box");
    if (box) {
      box.classList.toggle("hidden", $("comp-level")?.value !== "ratio");
    }
    const { sum } = getCompRatioValues();
    const sumEl = $("comp-ratio-sum");
    if (!sumEl) return;
    if (sum === 100) {
      sumEl.classList.remove("is-invalid");
      sumEl.innerHTML = `合計：<strong>100%</strong>（各組比例完全一致）`;
    } else {
      sumEl.classList.add("is-invalid");
      sumEl.innerHTML = `合計：<strong>${sum}%</strong>（請調整為 100%）`;
    }
  }

  function updateCompTurnModeUI() {
    const mode = $("comp-turn-mode")?.value;
    $("comp-team-qcount-group")?.classList.toggle("hidden", mode !== "sequential");
  }

  function formatDurationLabel(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return s === 0 ? `${m} 分鐘` : `${m} 分 ${s} 秒`;
  }

  async function startCompetition() {
    const levelMode = $("comp-level").value;
    const ratio = getCompRatioValues();
    if (levelMode === "ratio" && ratio.sum !== 100) {
      alert(`目前初級＋中級＋高級比例合計為 ${ratio.sum}%，請調整為 100% 再開始競賽！`);
      return;
    }

    const all = await loadAllCategories();
    const teamInputs = Array.from($("comp-team-names").querySelectorAll("input"));
    const teams = teamInputs.map((inp, idx) => ({
      name: inp.value.trim() || `第${idx + 1}組`,
      correct: 0,
      attempts: 0,
      counts: { easy: 0, medium: 0, hard: 0 },
      levelQueue: levelMode === "ratio" ? buildShuffledRatioCycle(ratio.easy, ratio.medium, ratio.hard) : [],
    }));

    const duration = parseInt($("comp-duration").value, 10) || 120;
    const turnMode = $("comp-turn-mode").value;
    const teamQCount = parseInt($("comp-team-qcount")?.value || "10", 10) || 0;
    const qTimeout = parseInt($("comp-q-timeout")?.value ?? "15", 10);
    const autoTts = $("comp-auto-tts").checked;
    $("toggle-tts-comp").checked = autoTts;

    const pools = buildPools(all);
    const mixedPool =
      levelMode === "all"
        ? shuffleArray(all)
        : levelMode === "auto" || levelMode === "ratio"
        ? []
        : shuffleArray(all.filter((q) => q.level === levelMode));

    state.compete = {
      active: true,
      teams,
      activeTeamIdx: 0,
      turnMode,
      teamQCount,
      duration,
      awaitingManualStart: false,
      levelMode,
      ratio,
      adaptiveLevel: "easy",
      adaptiveCorrectStreak: 0,
      adaptiveWrongStreak: 0,
      pools,
      mixedPool,
      currentQ: null,
      qIndex: 0,
      answered: false,
      timeLeft: duration,
      timerId: null,
      qTimeout,
      qTimerId: null,
      qTimeLeft: 0,
      autoNextTimerId: null,
    };

    $("compete-setup").classList.add("hidden");
    $("compete-result").classList.add("hidden");
    $("compete-arena").classList.remove("hidden");
    $("comp-timer-label").textContent = turnMode === "sequential" ? "本組剩餘時間" : "總剩餘時間";

    if (turnMode === "sequential") {
      promptTeamReady(0, "");
    } else {
      $("comp-ready-box").classList.add("hidden");
      $("comp-question-card").classList.remove("hidden");
      $("comp-host-bar").classList.remove("hidden");
      updateCompeteTimerUI();
      renderScoreboard();
      loadNextCompeteQuestion();
      startCompeteInterval();
    }
  }

  function startCompeteInterval() {
    if (state.compete.timerId) {
      clearInterval(state.compete.timerId);
    }
    state.compete.timerId = setInterval(() => {
      state.compete.timeLeft -= 1;
      updateCompeteTimerUI();
      if (state.compete.timeLeft <= 0) {
        if (state.compete.turnMode === "sequential") {
          advanceSequentialTeamOrFinish();
        } else {
          finishCompetition();
        }
      }
    }, 1000);
  }

  function promptTeamReady(teamIdx, prevSummary = "") {
    stopAutoNext("compete");
    stopQuestionTimer("compete");
    stopSpeech();
    stopListening();
    if (state.compete.timerId) {
      clearInterval(state.compete.timerId);
      state.compete.timerId = null;
    }

    state.compete.activeTeamIdx = teamIdx;
    state.compete.timeLeft = state.compete.duration;
    state.compete.awaitingManualStart = true;

    const team = state.compete.teams[teamIdx];
    updateCompeteTimerUI();
    renderScoreboard();

    $("comp-question-card").classList.add("hidden");
    $("comp-host-bar").classList.add("hidden");
    $("comp-qtimer-box").classList.add("hidden");
    $("comp-ready-box").classList.remove("hidden");

    const prevEl = $("comp-ready-prev");
    if (prevSummary) {
      prevEl.textContent = prevSummary;
      prevEl.classList.remove("hidden");
    } else {
      prevEl.classList.add("hidden");
    }

    const qPart = state.compete.teamQCount > 0 ? `，共 ${state.compete.teamQCount} 題` : "，限時內作答";
    $("comp-ready-title").textContent = `輪到「${team.name}」上場`;
    $("comp-ready-desc").textContent = `點擊下方按鈕後，才開始為「${team.name}」倒數計時（${formatDurationLabel(state.compete.duration)}${qPart}）並出題。`;
    $("btn-start-team-turn").textContent = `▶ 手動啟動「${team.name}」開始答題`;
  }

  function beginTeamTurn() {
    if (!state.compete.active || !state.compete.awaitingManualStart) return;
    state.compete.awaitingManualStart = false;
    $("comp-ready-box").classList.add("hidden");
    $("comp-question-card").classList.remove("hidden");
    $("comp-host-bar").classList.remove("hidden");
    loadNextCompeteQuestion();
    startCompeteInterval();
  }

  function advanceSequentialTeamOrFinish() {
    const curTeam = state.compete.teams[state.compete.activeTeamIdx];
    const summary = `${curTeam.name} 回合結束：共作答 ${curTeam.attempts} 題，答對 ${curTeam.correct} 題`;
    if (state.compete.activeTeamIdx + 1 < state.compete.teams.length) {
      promptTeamReady(state.compete.activeTeamIdx + 1, summary);
    } else {
      finishCompetition();
    }
  }

  function updateCompeteTimerUI() {
    const sec = Math.max(0, state.compete.timeLeft);
    const m = String(Math.floor(sec / 60)).padStart(2, "0");
    const s = String(sec % 60).padStart(2, "0");
    $("comp-timer").textContent = `${m}:${s}`;
    $("comp-timer-box").classList.toggle("is-urgent", sec <= 15);
  }

  function renderScoreboard() {
    const board = $("comp-scoreboard");
    board.innerHTML = "";
    state.compete.teams.forEach((team, idx) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = `team-card ${idx === state.compete.activeTeamIdx ? "is-active" : ""}`;
      const c = team.counts || { easy: 0, medium: 0, hard: 0 };
      card.innerHTML = `
        <div class="team-card-name">${escapeHtml(team.name)}</div>
        <div class="team-card-score">${team.correct} 分</div>
        <div class="team-card-sub">已答 ${team.attempts} 題（初${c.easy} 中${c.medium} 高${c.hard}）</div>
      `;
      card.addEventListener("click", () => {
        if (!state.compete.active || state.compete.answered || state.compete.turnMode === "sequential") return;
        state.compete.activeTeamIdx = idx;
        renderScoreboard();
        updateActiveTeamBadge();
      });
      board.appendChild(card);
    });
    updateActiveTeamBadge();
  }

  function updateActiveTeamBadge() {
    const team = state.compete.teams[state.compete.activeTeamIdx];
    $("comp-active-team-badge").textContent = `目前作答：${team.name}`;
  }

  function pickCompeteQuestion() {
    const c = state.compete;
    if (c.levelMode === "ratio") {
      const team = c.teams[c.activeTeamIdx];
      if (!team.levelQueue || team.levelQueue.length === 0) {
        team.levelQueue = buildShuffledRatioCycle(c.ratio.easy, c.ratio.medium, c.ratio.hard);
      }
      const targetLevel = team.levelQueue.pop();
      return popAdaptiveQuestion(c.pools, targetLevel);
    }
    if (c.levelMode === "auto") {
      return popAdaptiveQuestion(c.pools, c.adaptiveLevel);
    }
    if (c.mixedPool.length === 0) {
      // Refill if exhausted
      c.mixedPool = shuffleArray(state.allQuestions);
    }
    return c.mixedPool.pop();
  }

  function loadNextCompeteQuestion() {
    const q = pickCompeteQuestion();
    if (!q) {
      finishCompetition();
      return;
    }
    state.compete.currentQ = q;
    state.compete.qIndex += 1;
    state.compete.answered = false;

    applyLevelBadge($("comp-q-level"), q.level);
    $("comp-q-type").textContent = q.typeLabel;
    if (state.compete.turnMode === "sequential") {
      const team = state.compete.teams[state.compete.activeTeamIdx];
      const num = team.attempts + 1;
      $("comp-q-count").textContent =
        state.compete.teamQCount > 0 ? `第 ${num} / ${state.compete.teamQCount} 題` : `第 ${num} 題`;
    } else {
      $("comp-q-count").textContent = `第 ${state.compete.qIndex} 題`;
    }

    if (q.type === "book" || q.type === "match") {
      $("comp-ref-display").textContent = "作答後揭曉書卷與章節出處";
    } else {
      $("comp-ref-display").textContent = q.ref;
    }

    $("comp-question-text").textContent = q.q;
    $("comp-feedback").classList.add("hidden");

    const optsEl = $("comp-options");
    optsEl.innerHTML = "";
    q.opts.forEach((optText, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option-btn";
      btn.innerHTML = `
        <span class="option-key">${OPTION_LETTERS[i]}</span>
        <span class="option-text">${escapeHtml(optText)}</span>
      `;
      btn.addEventListener("click", () => handleCompeteAnswer(i));
      optsEl.appendChild(btn);
    });

    if ($("toggle-tts-comp").checked) {
      stopQuestionTimer("compete");
      if (state.compete.qTimeout > 0) {
        $("comp-qtimer-box")?.classList.remove("hidden");
        $("comp-qtimer").textContent = String(state.compete.qTimeout);
      } else {
        $("comp-qtimer-box")?.classList.add("hidden");
      }
      setHostStatus("compete", "🔊 虛擬主持人正在讀題，讀完後將自動開啟麥克風聽答案...");
      speakQuestion(q, "compete", true);
    } else {
      startQuestionTimer("compete", state.compete.qTimeout);
    }
  }

  function handleCompeteAnswer(selectedIdx, isTimeout = false) {
    if (!state.compete.active || state.compete.answered) return;
    state.compete.answered = true;
    stopQuestionTimer("compete");
    stopListening();

    const q = state.compete.currentQ;
    const isCorrect = !isTimeout && selectedIdx === q.ans;
    const team = state.compete.teams[state.compete.activeTeamIdx];
    team.attempts += 1;
    const qLvl = q.level || "medium";
    if (team.counts) {
      team.counts[qLvl] = (team.counts[qLvl] || 0) + 1;
    }
    if (isCorrect) {
      team.correct += 1;
    }

    if (state.compete.levelMode === "auto") {
      updateAdaptiveLevel(state.compete, isCorrect);
    }

    renderScoreboard();
    $("comp-ref-display").textContent = q.ref;

    const btns = $("comp-options").querySelectorAll(".option-btn");
    btns.forEach((btn, i) => {
      btn.disabled = true;
      if (i === q.ans) btn.classList.add("is-correct");
      else if (i === selectedIdx && !isCorrect) btn.classList.add("is-wrong");
    });

    const fbStatus = $("comp-feedback-status");
    if (isCorrect) {
      fbStatus.className = "feedback-header ok";
      fbStatus.textContent = `✓ ${team.name} 答對了！加 1 分`;
    } else if (isTimeout) {
      fbStatus.className = "feedback-header bad";
      fbStatus.textContent = `⏰ ${team.name} 作答時間到！算答錯，正確答案是 ${OPTION_LETTERS[q.ans]}. ${q.opts[q.ans]}`;
    } else {
      fbStatus.className = "feedback-header bad";
      fbStatus.textContent = `✗ ${team.name} 答錯了，正確答案是 ${OPTION_LETTERS[q.ans]}. ${q.opts[q.ans]}`;
    }

    $("comp-feedback-ref").textContent = `聖經出處（和合本）：${q.ref}`;
    $("comp-feedback-verse").textContent = `「${q.verseText}」`;
    $("comp-feedback").classList.remove("hidden");

    const autoNext = $("toggle-autonext-comp")?.checked;
    if ($("toggle-tts-comp").checked) {
      const announce = isCorrect
        ? `${team.name}答對了！聖經出處是 ${q.ref}。`
        : isTimeout
        ? `${team.name}作答時間到，算答錯。正確答案是 ${OPTION_LETTERS[q.ans]}，${q.opts[q.ans]}。聖經出處是 ${q.ref}。`
        : `${team.name}答錯了，正確答案是 ${OPTION_LETTERS[q.ans]}，${q.opts[q.ans]}。聖經出處是 ${q.ref}。`;
      speakText(announce, "compete", () => {
        if (autoNext) scheduleAutoNext("compete", 600);
      });
    } else if (autoNext) {
      scheduleAutoNext("compete", 1400);
    }
  }

  function nextCompeteQuestion() {
    stopAutoNext("compete");
    stopSpeech();
    if (!state.compete.active) return;
    if (state.compete.turnMode === "sequential") {
      const curTeam = state.compete.teams[state.compete.activeTeamIdx];
      if (state.compete.teamQCount > 0 && curTeam.attempts >= state.compete.teamQCount) {
        advanceSequentialTeamOrFinish();
        return;
      }
      loadNextCompeteQuestion();
      return;
    }
    if (state.compete.turnMode === "rotate") {
      state.compete.activeTeamIdx =
        (state.compete.activeTeamIdx + 1) % state.compete.teams.length;
      renderScoreboard();
    }
    loadNextCompeteQuestion();
  }

  function finishCompetition() {
    stopAutoNext("compete");
    stopQuestionTimer("compete");
    if (state.compete.timerId) {
      clearInterval(state.compete.timerId);
      state.compete.timerId = null;
    }
    state.compete.active = false;
    stopSpeech();
    stopListening();

    $("compete-arena").classList.add("hidden");
    $("compete-result").classList.remove("hidden");

    const sorted = state.compete.teams.slice().sort((a, b) => {
      if (b.correct !== a.correct) return b.correct - a.correct;
      const accA = a.attempts > 0 ? a.correct / a.attempts : 0;
      const accB = b.attempts > 0 ? b.correct / b.attempts : 0;
      return accB - accA;
    });

    const topScore = sorted[0].correct;
    const winners = sorted.filter((t) => t.correct === topScore).map((t) => t.name);
    $("comp-winner-title").textContent =
      topScore === 0
        ? "時間到・競賽結束"
        : winners.length > 1
        ? `🏆 平手冠軍：${winners.join("、")}`
        : `🏆 冠軍組別：${winners[0]}`;

    const podium = $("comp-podium-list");
    podium.innerHTML = "";
    sorted.forEach((team, idx) => {
      const acc = team.attempts > 0 ? Math.round((team.correct / team.attempts) * 100) : 0;
      const isWinner = team.correct === topScore && topScore > 0;
      const c = team.counts || { easy: 0, medium: 0, hard: 0 };
      const row = document.createElement("div");
      row.className = `podium-item ${isWinner ? "is-winner" : ""}`;
      row.innerHTML = `
        <div>
          <span class="podium-rank">第 ${idx + 1} 名・${escapeHtml(team.name)}</span>
          <div style="font-size:0.84rem;color:var(--text-muted);">共作答 ${team.attempts} 題（初${c.easy} 中${c.medium} 高${c.hard}）・正確率 ${acc}%</div>
        </div>
        <div class="podium-score">${team.correct} 題答對</div>
      `;
      podium.appendChild(row);
    });
  }

  // ==================== EXPLORER & MISTAKES ====================
  function createBankItemCard(q, extraActions = null) {
    const el = document.createElement("div");
    el.className = "bank-item";
    const optsHtml = q.opts
      .map(
        (opt, i) =>
          `<div class="bank-opt ${i === q.ans ? "is-ans" : ""}">${OPTION_LETTERS[i]}. ${escapeHtml(opt)}</div>`
      )
      .join("");
    const lvl = q.level || "medium";
    const lvlLabel = q.levelLabel || LEVEL_NAMES[lvl];

    el.innerHTML = `
      <div class="bank-item-header">
        <div class="bank-item-tags">
          <span class="pill pill-cat">${escapeHtml(getCatName(q.cat))}</span>
          <span class="pill pill-level level-${lvl}">${escapeHtml(lvlLabel)}</span>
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
    const levelVal = $("exp-level").value;
    const catVal = $("exp-cat").value;
    const bookVal = $("exp-book").value;
    const typeVal = $("exp-type").value;
    const kw = $("exp-search").value.trim().toLowerCase();

    let res = state.allQuestions;
    if (levelVal !== "all") res = res.filter((q) => q.level === levelVal);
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

  function pauseQuiz() {
    if (state.quiz.paused) {
      resumeQuiz();
      return;
    }
    state.quiz.paused = true;
    stopQuestionTimer("quiz");
    stopAutoNext("quiz");
    stopSpeech();
    stopListening();
    $("quiz-card").classList.add("is-paused");
    if (!state.quiz.answered) {
      $("quiz-options").querySelectorAll(".option-btn").forEach((b) => (b.disabled = true));
    }
    $("btn-pause-quiz").textContent = "▶ 繼續";
    $("btn-pause-quiz").classList.remove("btn-outline");
    $("btn-pause-quiz").classList.add("btn-primary");
    setHostStatus("quiz", "⏸ 測驗已暫停（時間、語音與換題已凍結，點擊「▶ 繼續」恢復）");
  }

  function resumeQuiz() {
    if (!state.quiz.paused) return;
    state.quiz.paused = false;
    $("quiz-card").classList.remove("is-paused");
    if (!state.quiz.answered) {
      $("quiz-options").querySelectorAll(".option-btn").forEach((b) => (b.disabled = false));
    }
    $("btn-pause-quiz").textContent = "⏸ 暫停";
    $("btn-pause-quiz").classList.remove("btn-primary");
    $("btn-pause-quiz").classList.add("btn-outline");
    setHostStatus("quiz", "可說「1/2/3/4」、「第一個～第四個」、「A/B/C/D」或直接唸出答案");
    if (!state.quiz.answered) {
      if (state.quiz.qTimeout > 0) {
        const rem = state.quiz.qTimeLeft > 0 ? state.quiz.qTimeLeft : state.quiz.qTimeout;
        startQuestionTimer("quiz", rem);
      }
    } else if ($("toggle-autonext-quiz")?.checked) {
      scheduleAutoNext("quiz", 600);
    }
  }

  function pauseCompete() {
    if (!state.compete.active || state.compete.awaitingManualStart) return;
    if (state.compete.paused) {
      resumeCompete();
      return;
    }
    state.compete.paused = true;
    if (state.compete.timerId) {
      clearInterval(state.compete.timerId);
      state.compete.timerId = null;
    }
    stopQuestionTimer("compete");
    stopAutoNext("compete");
    stopSpeech();
    stopListening();
    $("comp-question-card").classList.add("is-paused");
    if (!state.compete.answered) {
      $("comp-options").querySelectorAll(".option-btn").forEach((b) => (b.disabled = true));
    }
    $("btn-pause-comp").textContent = "▶ 繼續";
    $("btn-pause-comp").classList.remove("btn-outline");
    $("btn-pause-comp").classList.add("btn-primary");
    setHostStatus("compete", "⏸ 競賽已暫停（時間、語音與換題已凍結，點擊「▶ 繼續」恢復）");
  }

  function resumeCompete() {
    if (!state.compete.active || !state.compete.paused) return;
    state.compete.paused = false;
    $("comp-question-card").classList.remove("is-paused");
    if (!state.compete.answered) {
      $("comp-options").querySelectorAll(".option-btn").forEach((b) => (b.disabled = false));
    }
    $("btn-pause-comp").textContent = "⏸ 暫停";
    $("btn-pause-comp").classList.remove("btn-primary");
    $("btn-pause-comp").classList.add("btn-outline");
    setHostStatus("compete", "請目前作答組別作答，或點擊麥克風說出答案");
    startCompeteInterval();
    if (!state.compete.answered) {
      if (state.compete.qTimeout > 0) {
        const rem = state.compete.qTimeLeft > 0 ? state.compete.qTimeLeft : state.compete.qTimeout;
        startQuestionTimer("compete", rem);
      }
    } else if ($("toggle-autonext-comp")?.checked) {
      scheduleAutoNext("compete", 600);
    }
  }

  // ==================== EVENTS ====================
  function bindEvents() {
    $("nav-home-brand").addEventListener("click", () => switchView("home"));
    $("nav-home").addEventListener("click", () => switchView("home"));
    $("nav-compete").addEventListener("click", () => {
      switchView("compete");
      $("compete-setup").classList.remove("hidden");
      $("compete-arena").classList.add("hidden");
      $("compete-result").classList.add("hidden");
    });
    $("nav-explorer").addEventListener("click", openExplorer);
    $("nav-mistakes").addEventListener("click", openMistakes);

    $("btn-quick-10").addEventListener("click", () => {
      const qTimeout = parseInt($("select-q-timeout")?.value ?? "15", 10);
      startCustomQuiz({ count: 10, qtype: "all", testament: "all", level: "auto", qTimeout });
    });
    $("btn-open-compete").addEventListener("click", () => {
      switchView("compete");
      $("compete-setup").classList.remove("hidden");
      $("compete-arena").classList.add("hidden");
      $("compete-result").classList.add("hidden");
    });
    $("btn-open-explorer").addEventListener("click", openExplorer);

    $("btn-start-custom").addEventListener("click", () => {
      const level = $("select-level").value;
      const count = parseInt($("select-count").value, 10) || 20;
      const qtype = $("select-qtype").value;
      const testament = $("select-testament").value;
      const qTimeout = parseInt($("select-q-timeout")?.value ?? "15", 10);
      startCustomQuiz({ count, qtype, testament, level, qTimeout });
    });

    $("btn-quit-quiz").addEventListener("click", () => switchView("home"));
    $("btn-pause-quiz").addEventListener("click", pauseQuiz);
    $("btn-resume-quiz").addEventListener("click", resumeQuiz);
    $("btn-next-question").addEventListener("click", nextQuestion);

    $("btn-summary-home").addEventListener("click", () => switchView("home"));
    $("btn-retry-same").addEventListener("click", () => {
      const cfg = state.quiz.lastConfig;
      if (!cfg) {
        switchView("home");
      } else if (cfg.mode === "category") {
        startQuizFromCategory(cfg.catId, cfg.count, cfg.level, cfg.qTimeout);
      } else if (cfg.mode === "custom") {
        startCustomQuiz(cfg);
      } else {
        startCustomQuiz({ count: 20, qtype: "all", testament: "all", level: "auto", qTimeout: 15 });
      }
    });
    $("btn-review-round-mistakes").addEventListener("click", () => {
      if (state.quiz.roundMistakes.length > 0) {
        launchFixedQuiz(shuffleArray(state.quiz.roundMistakes), { mode: "mistakes" });
      }
    });

    // Virtual Host controls (Quiz)
    $("btn-read-quiz").addEventListener("click", () => {
      const q = state.quiz.questions[state.quiz.index];
      speakQuestion(q, "quiz");
    });
    $("btn-listen-quiz").addEventListener("click", () => startListening("quiz"));
    $("toggle-tts-quiz").addEventListener("change", (e) => {
      if ($("home-auto-tts")) $("home-auto-tts").checked = e.target.checked;
      if (!e.target.checked) {
        stopSpeech();
      } else if ($("view-quiz").classList.contains("active") && !state.quiz.answered) {
        const q = state.quiz.questions[state.quiz.index];
        if (q) speakQuestion(q, "quiz", true);
      }
    });
    $("toggle-autonext-quiz").addEventListener("change", (e) => {
      if ($("home-auto-next")) $("home-auto-next").checked = e.target.checked;
    });

    // Competition controls
    $("comp-team-count").addEventListener("change", renderTeamNameInputs);
    $("comp-turn-mode").addEventListener("change", updateCompTurnModeUI);
    $("btn-start-team-turn").addEventListener("click", beginTeamTurn);
    $("comp-level").addEventListener("change", updateRatioSummaryUI);
    ["comp-ratio-easy", "comp-ratio-medium", "comp-ratio-hard"].forEach((id) => {
      $(id)?.addEventListener("input", updateRatioSummaryUI);
    });
    document.querySelectorAll(".ratio-preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        $("comp-ratio-easy").value = btn.dataset.e;
        $("comp-ratio-medium").value = btn.dataset.m;
        $("comp-ratio-hard").value = btn.dataset.h;
        updateRatioSummaryUI();
      });
    });
    $("btn-start-compete").addEventListener("click", startCompetition);
    $("btn-quit-compete").addEventListener("click", finishCompetition);
    $("btn-pause-comp").addEventListener("click", pauseCompete);
    $("btn-resume-comp").addEventListener("click", resumeCompete);
    $("btn-next-comp").addEventListener("click", nextCompeteQuestion);
    $("btn-compete-again").addEventListener("click", () => {
      $("compete-result").classList.add("hidden");
      $("compete-setup").classList.remove("hidden");
    });
    $("btn-compete-home").addEventListener("click", () => switchView("home"));

    $("btn-read-comp").addEventListener("click", () => {
      speakQuestion(state.compete.currentQ, "compete");
    });
    $("btn-listen-comp").addEventListener("click", () => startListening("compete"));
    $("toggle-tts-comp").addEventListener("change", (e) => {
      if (!e.target.checked) stopSpeech();
    });

    // Explorer filters
    $("exp-level").addEventListener("change", applyExplorerFilters);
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
      launchFixedQuiz(picked, { mode: "filtered" });
    });

    // Mistakes toolbar
    $("btn-start-mistakes-quiz").addEventListener("click", () => {
      if (state.mistakes.length > 0) {
        launchFixedQuiz(shuffleArray(state.mistakes), { mode: "mistakes" });
      }
    });
    $("btn-clear-mistakes").addEventListener("click", () => {
      if (state.mistakes.length > 0 && confirm("確定要清空所有錯題紀錄嗎？")) {
        state.mistakes = [];
        saveMistakes();
        renderMistakesList();
      }
    });

    // Keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      const keyMap = { "1": 0, "2": 1, "3": 2, "4": 3, a: 0, b: 1, c: 2, d: 3 };
      const k = e.key.toLowerCase();

      if ($("view-quiz").classList.contains("active") && !state.quiz.paused) {
        if (!state.quiz.answered && k in keyMap) {
          e.preventDefault();
          handleSelectOption(keyMap[k]);
        } else if (state.quiz.answered && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          nextQuestion();
        }
      } else if ($("view-compete").classList.contains("active") && state.compete.active && !state.compete.awaitingManualStart && !state.compete.paused) {
        if (!state.compete.answered && k in keyMap) {
          e.preventDefault();
          handleCompeteAnswer(keyMap[k]);
        } else if (state.compete.answered && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          nextCompeteQuestion();
        }
      }
    });
  }

  async function init() {
    bindEvents();
    renderTeamNameInputs();
    updateCompTurnModeUI();
    updateRatioSummaryUI();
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
