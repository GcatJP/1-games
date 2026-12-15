/* ============================================================
   battle.js  -  underwater boss-battle engine, Adventure Island 1
   Each unit page only supplies its data via Battle.start({...}).
   Needs: battle.css (same folder)

   Every item is a letter + a picture word:
     { letter:"a", word:"apple", img:"a", sound:"a.m4a" }
       letter  shown as text (Comic Sans) and sounded with sound (../audio/a.m4a)
       word    shown as a picture (../images/<img>.png) and said by the built-in voice
       img     picture file name, or a list to try in order: ["h","hat"]
       sound   phonics audio file. Missing / fails to load -> built-in voice says tts (or the letter)
       wordSound  (optional) audio file for the picture name; default is the built-in voice
       tts     (optional) what the built-in voice says if the phonics file is missing

   Round types
     "listen"  hear a sound, tap 1 of 4 buttons (letters and pictures mixed)
     "yesno"   see a letter or picture + hear a sound, green Yes / red No
     "memory"  see 3 cards (letters and pictures mixed) for a few seconds, they flip,
               hear a sound, tap the matching card
   ============================================================ */
const Battle = (() => {
        if (cfg.textOnly) {
      const picGrid = app.querySelector('[data-kind="pic"]')?.parentElement;
      picGrid?.previousElementSibling.remove();
      picGrid?.remove();
    }
  /* ---------------- defaults (override any of these in a unit page) ---------------- */
  const DEFAULTS = {
    imgPath: "../images/",
    audioPath: "../audio/",
    hearts: 5,
    hitsPerRound: 6,
    optionCount: 4, // buttons in the "listen" round
    memoryCount: 3, // cards in the "memory" round
    memorySeconds: 5, // how long the cards stay face up
    monsterPrefix: "1mon",
    monsterSets: ["1mon", "2mon", "3mon", "4mon"], // one is picked at random each game
    bossName: "Monster",
    bossNames: {
      "1mon": ["Godzilla Monster"],
      "2mon": ["House Monster"],
      "3mon": ["Pink Monster"],
      "4mon": ["Mushroom Monster"],
    },
    items: [], // the new letters + pictures of this unit (must all be tapped in the study screen)
    review: [], // optional: items from earlier units. Used in the questions and shown in a review row
    rounds: ["listen", "yesno", "memory"],
    heading: "おとと ことばを おぼえよう！",
    topicJp: "おと と ことば",
    story: null, // optional array of intro lines (hiragana only)
  };

  const HERO_A = "sh1"; // Sami
  const HERO_B = "kh1"; // Kevin
  const HIT_WORDS = ["POW!", "BAM!", "WHAM!", "ZAP!", "BOOM!", "SMASH!"];
  const PRAISE = ["Great!", "Awesome!", "Super!", "Nice hit!", "Fantastic!", "Wow!"];
  const MUSIC_BPM = [124, 132, 142];
  const MANNER_NOTE =
    "おうちで あそぶ ときは、マナーモードを オフに して、おとを だしてね！ 🔊";

  /* explanation text for each round type (hiragana + katakana only) */
  const ROUND_BASE = {
    listen: {
      icon: "👂",
      short: "きいて えらぶ",
      title: "👂 Listen!",
      lines: ["おとを きいてね。", "おなじ えか もじを タップ！"],
      say: "おとを きいてね。 おなじ えか もじを タップ！",
    },
    yesno: {
      icon: "🟢🔴",
      short: "Yes か No",
      title: "Yes or No?",
      lines: [
        "えか もじと おとは おなじ？",
        'おなじ なら <b class="yes-txt">みどり</b> の Yes！',
        'ちがう なら <b class="no-txt">あか</b> の No！',
      ],
      say: "えか もじと おとは おなじ？ おなじ なら みどりの イエス。 ちがう なら あかい ノー。",
    },
    memory: {
      icon: "🫧",
      short: "おぼえて えらぶ",
      title: "🫧 Remember!",
      lines: [
        "3つの カードを よく みてね！",
        "カードが うらがえしに なるよ。",
        "おとを きいて、おなじ カードを タップ！",
        "ちがうと モンスターが こうげき！",
      ],
      say: "3つの カードを よく みてね。 カードが うらがえしに なるよ。 おとを きいて、おなじ カードを タップ！ ちがうと モンスターが こうげき！",
    },
  };

  let cfg = null;
  let app = null;
  let state = {};
  let studied = new Set();

  /* ---------------- helpers ---------------- */
  const $ = (id) => document.getElementById(id);
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  const sample = (arr, n) => shuffle(arr).slice(0, n);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const esc = (s) =>
    String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  const rounds = () => cfg.rounds.map((r) => (typeof r === "string" ? { type: r } : r));
  function roundInfo(rd) {
        if (rd.info) return rd.info;
    const info = { ...(ROUND_BASE[rd.type] || ROUND_BASE.listen) };
    if (rd.lines) info.lines = rd.lines;
    if (rd.say) info.say = rd.say;
    return info;
  }

  /* an "entry" is one thing on screen: a letter (kind "letter") or a picture (kind "pic") */
  const poolItems = () => cfg.items.concat(cfg.review || []);
  const allEntries = () => poolItems().flatMap((it) => [{ kind: "letter", item: it }, { kind: "pic", item: it }]);
  const sameEntry = (a, b) => a.kind === b.kind && a.item === b.item;

  /* picture: tries each file name in turn, then falls back to a shell */
  function pic(it) {
    const keys = [].concat(it.img || it.word);
    const alts = keys.slice(1).join(",");
    return `<img src="${cfg.imgPath}${keys[0]}.png" alt="" data-alts="${alts}" onerror="Battle.imgFail(this)" />`;
  }
  function imgFail(img) {
    const alts = (img.dataset.alts || "").split(",").filter(Boolean);
    if (alts.length) {
      const next = alts.shift();
      img.dataset.alts = alts.join(",");
      img.src = `${cfg.imgPath}${next}.png`;
    } else {
      img.outerHTML = '<span class="cat-emoji">🐚</span>';
    }
  }
  const face = (e) =>
    e.kind === "letter" ? `<span class="letter-tile">${esc(e.item.letter)}</span>` : pic(e.item);
  const entryName = (e) => (e.kind === "letter" ? e.item.letter : e.item.word);

  function monSrc(n) {
    return `${cfg.imgPath}${cfg.monsterPrefix}${n}.png`;
  }
  function bossNameOf(n) {
    const names = cfg.bossNames;
    const list = Array.isArray(names) ? names : (names || {})[cfg.monsterPrefix] || [];
    return list[n - 1] ?? list[0] ?? cfg.bossName ?? "";
  }
  function monImgTag(n, id) {
    return `<img ${id ? `id="${id}"` : ""} src="${monSrc(n)}" alt="monster" onerror="this.outerHTML='<div style=&quot;font-size:7rem&quot;>🐙</div>'" />`;
  }
  function heroImg(name) {
    return `<img src="${cfg.imgPath}${name}.png" alt="" onerror="this.style.display='none'" />`;
  }
  function restartAnim(el, cls) {
    if (!el) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }

  /* ---------------- audio: web audio context ---------------- */
  let audioCtx = null;
  function getCtx() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    return audioCtx;
  }

  /* ---- voice: phonics files (a.m4a ...) and the built-in voice ---- */
  const bufCache = {};
  let voiceGain = null;
  let curSrc = null;
  let curEl = null;
  let voiceToken = 0;

  const decode = (ctx, ab) =>
    new Promise((res, rej) => {
      const p = ctx.decodeAudioData(ab, res, rej);
      if (p && p.catch) p.catch(rej);
    });
  function loadBuf(file) {
    if (!bufCache[file]) {
      bufCache[file] = fetch(cfg.audioPath + file)
        .then((r) => {
          if (!r.ok) throw new Error("missing");
          return r.arrayBuffer();
        })
        .then((ab) => decode(getCtx(), ab))
        .catch((err) => {
          console.warn("Battle: web audio could not load", cfg.audioPath + file, err);
          return null; /* null = try a plain audio tag, then the built-in voice */
        });
    }
    return bufCache[file];
  }
  function voiceOut() {
    if (!voiceGain) {
      voiceGain = getCtx().createGain();
      voiceGain.gain.value = 1;
      voiceGain.connect(getCtx().destination);
    }
    return voiceGain;
  }
  function stopVoice() {
    voiceToken++;
    try {
      if (curSrc) curSrc.stop();
    } catch (e) {}
    curSrc = null;
    try {
      if (curEl) curEl.pause();
    } catch (e) {}
    curEl = null;
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  }
  function speakText(text, lang = "en-US", rate = 0.85) {
    stopVoice();
    if (!("speechSynthesis" in window) || !text) return;
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang;
    utter.rate = rate;
    window.speechSynthesis.speak(utter);
    Music.duck(1.6);
  }
  /* plain <audio> tag: works when fetch / decoding can't (files on another site, some phone browsers) */
  function playElement(file, fallbackText, mine) {
    const a = new Audio(cfg.audioPath + file);
    curEl = a;
    a.onerror = () => {
      console.warn("Battle: could not load", a.src);
      if (mine === voiceToken) speakText(fallbackText);
    };
    a.onplaying = () => Music.duck((a.duration || 1) + 0.25);
    a.play().catch((err) => {
      console.warn("Battle: could not play", a.src, err);
      if (mine === voiceToken) speakText(fallbackText);
    });
  }
  function playFile(file, fallbackText) {
    stopVoice();
    const mine = voiceToken;
    loadBuf(file).then((buf) => {
      if (mine !== voiceToken) return;
      if (!buf) return playElement(file, fallbackText, mine);
      const ctx = getCtx();
      const go = () => {
        if (mine !== voiceToken) return;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(voiceOut());
        src.start();
        curSrc = src;
        Music.duck(buf.duration + 0.25);
      };
      if (ctx.state === "running") go();
      else ctx.resume().then(go).catch(() => speakText(fallbackText));
    });
  }
  /* letters use their phonics sound; pictures use the built-in voice saying the word */
  function playEntry(e) {
    const it = e.item;
    if (e.kind === "letter") return it.sound ? playFile(it.sound, it.tts || it.letter) : speakText(it.tts || it.letter);
    return it.wordSound ? playFile(it.wordSound, it.word) : speakText(it.word);
  }

  /* ---------------- sound effects ---------------- */
  function playTone(freq, startTime, duration, gainPeak, type = "triangle") {
    const ctx = getCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    osc.connect(gain);
    gain.connect(ctx.destination);
    gain.gain.setValueAtTime(0, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }
  function playSweep(from, to, duration, gainPeak, type = "square") {
    const ctx = getCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, now);
    osc.frequency.exponentialRampToValueAtTime(to, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }
  function playGemSound() {
    /* two quick bubble pops */
    const now = getCtx().currentTime;
    [0, 0.09].forEach((d, i) => {
      const ctx = getCtx();
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      const f = i ? 900 : 650;
      osc.frequency.setValueAtTime(f, now + d);
      osc.frequency.exponentialRampToValueAtTime(f * 1.9, now + d + 0.1);
      osc.connect(g);
      g.connect(ctx.destination);
      g.gain.setValueAtTime(0.2, now + d);
      g.gain.exponentialRampToValueAtTime(0.001, now + d + 0.14);
      osc.start(now + d);
      osc.stop(now + d + 0.16);
    });
  }
  function playHitSound() {
    const now = getCtx().currentTime;
    playSweep(520, 70, 0.25, 0.25, "square");
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => playTone(f, now + 0.05 + i * 0.07, 0.2, 0.14));
  }
  function playRoarSound() {
    playSweep(170, 45, 0.55, 0.28, "sawtooth");
    const now = getCtx().currentTime;
    playTone(196, now, 0.18, 0.1);
    playTone(155, now + 0.08, 0.2, 0.1);
  }
  function playRoundClearSound() {
    const now = getCtx().currentTime;
    [523.25, 659.25, 783.99, 659.25, 783.99, 1046.5].forEach((f, i) => playTone(f, now + i * 0.11, 0.25, 0.2));
  }
  function playFightSound() {
    const now = getCtx().currentTime;
    playTone(392, now, 0.15, 0.2, "square");
    playTone(392, now + 0.16, 0.15, 0.2, "square");
    playTone(587.33, now + 0.32, 0.35, 0.22, "square");
  }
  function playWinFanfare() {
    const now = getCtx().currentTime;
    const notes = [523.25, 523.25, 659.25, 783.99, 1046.5, 1318.51, 1046.5, 1318.51, 1567.98];
    const times = [0, 0.15, 0.3, 0.45, 0.6, 0.8, 1.0, 1.15, 1.35];
    notes.forEach((f, i) => playTone(f, now + times[i], 0.35, 0.22));
  }
  function playGameOverSound() {
    const now = getCtx().currentTime;
    [392, 349.23, 329.63, 261.63].forEach((f, i) => playTone(f, now + i * 0.2, 0.3, 0.16));
  }

  /* ---------------- background music (original, made with the web audio api) ----------------
     story  = slow, dreamy: soft pads, a gentle bell melody, drifting bubble pops
     battle = brisk and bouncy: bubbly bass, light drums, a catchy melody
     Everything runs through a low-pass filter so it sounds like it is under the water.
     VOL is the music level. The voices play at full level (1.0), so keep this well below that. */
  const Music = (() => {
    const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const STEPS = 32; // 4 bars x 8 eighth-notes
    const VOL = 0.4;
    const R = null;
    const TRACKS = {
      story: {
        bpm: 84,
        mode: "calm",
        roots: [48, 45, 41, 43], // C  Am  F  G
        chords: [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 64]],
        mel: [
          76, R, 79, R, 81, R, 79, R,
          76, R, 72, R, 69, R, 72, R,
          77, R, 81, R, 84, R, 81, R,
          79, R, 76, R, 74, R, 72, R,
        ],
      },
      battle: {
        bpm: 132,
        mode: "drive",
        roots: [45, 41, 48, 43], // Am  F  C  G
        chords: [[57, 60, 64], [53, 57, 60], [60, 64, 67], [55, 59, 62]],
        mel: [
          81, R, 84, 81, 79, R, 76, 79,
          77, R, 81, 77, 76, R, 72, 76,
          79, R, 84, 79, 76, R, 79, 84,
          83, R, 79, 74, 79, R, 83, 86,
        ],
      },
    };
    let master = null, timer = null, step = 0, nextTime = 0;
    let cur = null, key = null, wanted = null, muted = false, noiseBuf = null;

    function out() {
      const ctx = getCtx();
      if (!master) {
        master = ctx.createGain();
        master.gain.value = muted ? 0 : VOL;
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 3400;
        master.connect(lp);
        lp.connect(ctx.destination);
      }
      return master;
    }
    function note(freq, t, dur, vol, type, attack = 0.01) {
      const ctx = getCtx();
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      osc.connect(g);
      g.connect(out());
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + attack);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }
    function kick(t, vol) {
      const ctx = getCtx();
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(140, t);
      osc.frequency.exponentialRampToValueAtTime(45, t + 0.15);
      osc.connect(g);
      g.connect(out());
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      osc.start(t);
      osc.stop(t + 0.22);
    }
    function noiseHit(t, dur, vol, hp) {
      const ctx = getCtx();
      if (!noiseBuf) {
        noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.3, ctx.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      const src = ctx.createBufferSource();
      const f = ctx.createBiquadFilter();
      const g = ctx.createGain();
      src.buffer = noiseBuf;
      f.type = "highpass";
      f.frequency.value = hp;
      src.connect(f);
      f.connect(g);
      g.connect(out());
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.start(t);
      src.stop(t + dur + 0.02);
    }
    /* a little "blup" that rises in pitch */
    function bubble(t) {
      const ctx = getCtx();
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const f0 = 500 + Math.random() * 700;
      osc.type = "sine";
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.exponentialRampToValueAtTime(f0 * 1.8, t + 0.09);
      osc.connect(g);
      g.connect(out());
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.06, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      osc.start(t);
      osc.stop(t + 0.14);
    }
    function playStep(s, t) {
      const bar = Math.floor(s / 8);
      const p = s % 8;
      const eighth = 60 / cur.bpm / 2;
      const root = cur.roots[bar];
      const m = cur.mel[s];
      if (cur.mode === "calm") {
        if (p === 0) cur.chords[bar].forEach((c) => note(mtof(c), t, eighth * 8, 0.035, "sine", 0.5));
        if (p === 0 || p === 4) note(mtof(root - 12), t, eighth * 3.5, 0.12, "sine", 0.03);
        if (m) {
          note(mtof(m), t, eighth * 2.6, 0.06, "sine", 0.01);
          note(mtof(m + 12), t, eighth * 1.2, 0.012, "triangle", 0.01); /* bell shimmer */
        }
        if (p % 2 === 1 && Math.random() < 0.3) bubble(t);
      } else {
        const hi = p === 3 || p === 7 ? 12 : 0;
        note(mtof(root - 12 + hi), t, eighth * 0.9, 0.13, "triangle");
        if (p === 0 || p === 4) kick(t, 0.28);
        if (p === 2 || p === 6) noiseHit(t, 0.08, 0.06, 2200);
        noiseHit(t, 0.03, 0.02, 7000);
        if (m) note(mtof(m), t, eighth * 1.1, 0.07, "triangle");
        if (p === 0) cur.chords[bar].forEach((c) => note(mtof(c), t, eighth * 4, 0.02, "sine", 0.05));
        if (p % 2 === 1 && Math.random() < 0.18) bubble(t);
      }
    }
    function tick() {
      if (!cur) return;
      const ctx = getCtx();
      while (nextTime < ctx.currentTime + 0.2) {
        playStep(step, nextTime);
        nextTime += 60 / cur.bpm / 2;
        step = (step + 1) % STEPS;
      }
    }
    function begin(req) {
      const k = req.name + ":" + (req.bpm || "");
      if (key === k && timer) return;
      clearInterval(timer);
      cur = { ...TRACKS[req.name] };
      if (req.bpm) cur.bpm = req.bpm;
      key = k;
      step = 0;
      nextTime = getCtx().currentTime + 0.5; // lets the fight sting play first
      timer = setInterval(tick, 50);
    }
    function tryStart() {
      if (!wanted) return;
      if (getCtx().state !== "running") return;
      begin(wanted);
    }
    function play(name, bpm) {
      wanted = { name, bpm };
      getCtx().resume().then(tryStart).catch(() => {});
    }
    function stop() {
      clearInterval(timer);
      timer = null;
      cur = null;
      key = null;
      wanted = null;
    }
    /* lower the music for a moment while a voice is talking */
    function duck(sec) {
      if (!master || muted) return;
      const now = getCtx().currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setTargetAtTime(VOL * 0.35, now, 0.05);
      master.gain.setTargetAtTime(VOL, now + sec, 0.25);
    }

    /* browsers block sound until the first tap: start the waiting track then */
    ["pointerdown", "touchstart", "keydown"].forEach((ev) =>
      document.addEventListener(ev, () => getCtx().resume().then(tryStart).catch(() => {}), { passive: true }),
    );
    document.addEventListener("visibilitychange", () => {
      if (!audioCtx) return;
      document.hidden ? audioCtx.suspend() : audioCtx.resume();
    });

    /* mute button (music only, voices and effects stay on) */
    function addMuteButton() {
      if (document.getElementById("musicToggle")) return;
      const mb = document.createElement("button");
      mb.id = "musicToggle";
      mb.textContent = "🎵";
      mb.setAttribute("aria-label", "Music on/off");
      mb.style.cssText =
        "position:fixed;top:calc(16px + env(safe-area-inset-top, 0px));right:16px;z-index:10;font-size:1.1rem;background:#ffd23f;border:3px solid #06304f;border-radius:999px;padding:6px 12px;box-shadow:0 3px 0 #06304f;cursor:pointer;";
      mb.onclick = () => {
        muted = !muted;
        if (master) {
          master.gain.cancelScheduledValues(0);
          master.gain.value = muted ? 0 : VOL;
        }
        mb.textContent = muted ? "🔇" : "🎵";
      };
      document.body.appendChild(mb);
    }

    return { play, stop, duck, addMuteButton };
  })();

  /* ---------------- the sea behind the page ---------------- */
  function addSea() {
    if (document.querySelector(".sea")) return;
    const sea = document.createElement("div");
    sea.className = "sea";
    sea.setAttribute("aria-hidden", "true");
    let h = '<div class="ray"></div><div class="ray"></div><div class="ray"></div>';
    for (let i = 0; i < 14; i++) {
      const s = 10 + Math.random() * 26;
      h += `<span class="bub" style="left:${(Math.random() * 100).toFixed(1)}%;width:${s.toFixed(0)}px;height:${s.toFixed(0)}px;animation-duration:${(6 + Math.random() * 7).toFixed(1)}s;animation-delay:${(-Math.random() * 10).toFixed(1)}s"></span>`;
    }
    [
      ["🐠", 14, 26, false, 4],
      ["🐟", 34, 34, true, 14],
      ["🐡", 58, 30, false, 20],
      ["🐠", 76, 40, true, 8],
    ].forEach(([e, top, dur, back, delay]) => {
      h += `<span class="fish${back ? " back" : ""}" style="top:${top}%;animation-duration:${dur}s;animation-delay:${-delay}s">${e}</span>`;
    });
    h += '<div class="seafloor"><span>🪸</span><span>🌿</span><span>🐚</span><span>🪸</span><span>🌿</span><span>🦀</span></div>';
    sea.innerHTML = h;
    document.body.prepend(sea);
  }

  /* ---------------- state ---------------- */
  function resetAll() {
    studied = new Set();
    if (cfg.monsterSets && cfg.monsterSets.length) cfg.monsterPrefix = pick(cfg.monsterSets);
    state = {
      screen: "story",
      round: 0,
      hits: 0,
      hearts: cfg.hearts,
      wrongTotal: 0,
      lastId: null,
      ynHist: [],
      q: null,
    };
  }

  function render() {
    if (state.screen === "story") return renderStory();
    if (state.screen === "study") return renderStudy();
    if (state.screen === "explain") return renderExplain();
    if (state.screen === "victory") return renderVictory();
  }

  /* ---------------- 1. story ---------------- */
  function renderStory() {
    Music.play("story");
    const rs = rounds();
    const lines = cfg.story || [
      "うみに モンスターが あらわれた！",
      "えいごで たたかおう！",
      `${rs.length}つの ラウンドを クリアしよう！`,
    ];
    const ps = lines
      .map((t, i) => {
        const hot = i === lines.length - 1 ? ' class="hot"' : "";
        return `<p${hot} style="animation-delay:${(0.3 + i).toFixed(1)}s">${t}</p>`;
      })
      .join("");
    const noteDelay = (0.3 + lines.length).toFixed(1);
    const btnDelay = (1.3 + lines.length).toFixed(1);
    const overview = rs
      .map((rd, i) => {
        const inf = roundInfo(rd);
        return `<div class="intro-round"><b>ROUND ${i + 1}</b><span>${inf.icon}</span>${inf.short}</div>`;
      })
      .join("");

    app.innerHTML = `
      <div class="story">
        <span class="leaf" style="top:8px;left:6px">🐙</span>
        <span class="leaf" style="top:6px;right:8px;animation-delay:.8s">🐠</span>
        <span class="leaf" style="top:150px;left:-4px;animation-delay:1.4s">🪸</span>
        <span class="leaf" style="top:140px;right:-2px;animation-delay:.4s">🐚</span>

        <div class="story-title">Adventure Island 🐠</div>
        ${monImgTag(1).replace("<img ", '<img class="shadow-monster" ')}
        <div class="story-heroes">${heroImg(HERO_A)}${heroImg(HERO_B)}</div>

        <div class="dialogue">
          ${ps}
          <p class="note" style="animation-delay:${noteDelay}s">${MANNER_NOTE}</p>
        </div>

        <div class="intro-rounds" style="animation-delay:${noteDelay}s">${overview}</div>

        <div class="btn-row" style="animation-delay:${btnDelay}s">
          <button class="btn btn-primary btn-big" id="acceptBtn">
            Let's go!
            <small>いくよ！</small>
          </button>
        </div>
      </div>
    `;
    $("acceptBtn").onclick = () => {
      Music.stop();
      playFightSound();
      state.screen = "study";
      render();
    };
  }

  /* ---------------- 2. study screen (tap every card) ---------------- */
  function renderStudy() {
    const sounds = cfg.items
      .map(
        (it, i) => `
          <div class="vocab-card sound" data-gem="L${i}" data-kind="letter" data-i="${i}">
            <span class="star">⭐</span>
            <div class="icon-box"><span class="letter-tile">${esc(it.letter)}</span></div>
            <div class="label"><div class="en-word">🔊</div></div>
          </div>`,
      )
      .join("");
    const words = cfg.items
      .map(
        (it, i) => `
          <div class="vocab-card" data-gem="P${i}" data-kind="pic" data-i="${i}">
            <span class="star">⭐</span>
            <div class="icon-box">${pic(it)}</div>
            <div class="label"><div class="en-word">${esc(it.word)}</div></div>
          </div>`,
      )
      .join("");

    const reviewHtml = (cfg.review || []).length
      ? `<div class="study-label">🔁 ふくしゅう</div>
         <div class="vocab-grid">${cfg.review
           .map(
             (it, i) => `
          <div class="vocab-card review" data-rev="${i}">
            <div class="icon-box">${pic(it)}</div>
            <div class="label"><div class="en-word">${esc(it.letter)} · ${esc(it.word)}</div></div>
          </div>`,
           )
           .join("")}</div>`
      : "";

    app.innerHTML = `
      <h2 class="section-title">${cfg.heading}</h2>

      <div class="help-bubble">
        ${heroImg(HERO_A)}
        <div class="txt"><span class="en">Help us!</span><br>モンスターを たおす ために、${cfg.topicJp} を おぼえて！</div>
        ${heroImg(HERO_B)}
      </div>

      <p class="jp">
        カードを タップして、おとを きこう。<br>
        ぜんぶ タップすると バトルが はじまるよ！
      </p>
      <div class="gem-counter" id="gemCounter"></div>
      <div class="gem-bar"><div id="gemFill"></div></div>

      <div class="study-label">🔊 おと</div>
      <div class="vocab-grid">${sounds}</div>
      <div class="study-label">🖼️ ことば</div>
      <div class="vocab-grid">${words}</div>
      ${reviewHtml}

      <div class="btn-row">
        <button class="btn btn-primary btn-big" id="battleBtn">⚔️ Battle!</button>
      </div>
    `;

        const battleBtn = $("battleBtn");
    const soundGrid = app.querySelector(".sound")?.parentElement;
    if (cfg.picturesOnly && soundGrid) {
      soundGrid.previousElementSibling.remove();
      soundGrid.remove();
    }
    if (cfg.textOnly) {
      const picGrid = app.querySelector('[data-kind="pic"]')?.parentElement;
      picGrid?.previousElementSibling.remove();
      picGrid?.remove();
    }
       const gemEls = [...app.querySelectorAll("[data-gem]")];
    const total = gemEls.length;
    

    function updateGems() {
      const n = studied.size;
      $("gemCounter").textContent = `💎 ${n} / ${total}`;
      $("gemFill").style.width = total ? `${(n / total) * 100}%` : "100%";
      const ready = n >= total;
      battleBtn.disabled = !ready;
      battleBtn.classList.toggle("btn-big", ready);
      battleBtn.innerHTML = ready
        ? `⚔️ Battle Start!<small>たたかいへ！</small>`
        : `Battle<small>ぜんぶ タップしてね</small>`;
    }
    updateGems();

    gemEls.forEach((el) => {
      const gid = el.dataset.gem;
      if (studied.has(gid)) el.classList.add("got");
      el.addEventListener("click", () => {
        playEntry({ kind: el.dataset.kind, item: cfg.items[Number(el.dataset.i)] });
        if (!studied.has(gid)) {
          studied.add(gid);
          el.classList.add("got");
          playGemSound();
          updateGems();
        }
      });
    });

    /* review cards: tap to hear the word, then the sound (not needed to start the battle) */
    app.querySelectorAll("[data-rev]").forEach((el) => {
      el.addEventListener("click", () => {
        const it = cfg.review[Number(el.dataset.rev)];
        playEntry({ kind: "pic", item: it });
        setTimeout(() => playEntry({ kind: "letter", item: it }), 1100);
      });
    });

    battleBtn.onclick = () => {
      if (battleBtn.disabled) return;
      state.wrongTotal = 0;
      state.round = 0;
      state.screen = "explain";
      render();
    };
  }

  /* ---------------- 2b. round explanation (demo + spoken Japanese) ---------------- */
  function demoHtml(type) {
    const its = cfg.items;
    const a = its[0];
    const b = its[1] || a;
    const c = its[2] || a;
    const d = its[3] || b;
    const tile = (e, extra = "") => `<div class="demo-tile${extra}">${face(e)}${extra.includes("pick") ? '<span class="demo-hand">👆</span>' : ""}</div>`;
    const L = (it) => ({ kind: "letter", item: it });
    const P = (it) => ({ kind: "pic", item: it });

    if (type === "yesno")
      return `<div class="demo">
        <div class="demo-tile">${face(L(a))}</div>
        <div class="demo-ear">🔊</div>
        <div class="demo-yn">
          <div class="demo-btn yes">Yes! ○<span class="demo-hand">👆</span></div>
          <div class="demo-btn no">No! ✕</div>
        </div>
      </div>`;
    if (type === "memory")
      return `<div class="demo">
        ${tile(L(a))}${tile(P(b))}${tile(L(c))}
        <div class="demo-arrow">➜</div>
        <div class="demo-tile mem-demo-back">?</div>
        <div class="demo-tile mem-demo-back pick">?<span class="demo-hand">👆</span></div>
        <div class="demo-tile mem-demo-back">?</div>
      </div>`;
    return `<div class="demo">
      <div class="demo-ear">🔊</div><div class="demo-arrow">➜</div>
      <div class="demo-grid">
        ${tile(L(a), " pick")}${tile(P(b))}${tile(P(c))}${tile(L(d))}
      </div>
    </div>`;
  }

  function renderExplain() {
    const rs = rounds();
    const rd = rs[state.round];
    const info = roundInfo(rd);
    app.innerHTML = `
      <div class="explain">
        <span class="round-tag big">ROUND ${state.round + 1} / ${rs.length}</span>
        <h2 class="section-title">${info.title}</h2>
                ${rd.demo || demoHtml(rd.type)}
        <div class="explain-text">${info.lines.map((l) => `<p>${l}</p>`).join("")}</div>
        <button class="speak-btn big" id="explainSay" aria-label="Listen">🔊</button>
        <div class="btn-row">
          <button class="btn btn-primary btn-big" id="goBtn">Start!<small>はじめる！</small></button>
        </div>
      </div>
    `;
    $("explainSay").onclick = () => speakText(info.say, "ja-JP", 0.9);
    setTimeout(() => {
      if (state.screen === "explain") speakText(info.say, "ja-JP", 0.9);
    }, 400);
    $("goBtn").onclick = () => {
      stopVoice();
      startRound(state.round);
    };
  }

  /* ---------------- 3. battle ---------------- */
  function startRound(r) {
    state.screen = "battle";
    state.round = r;
        cfg.baseHits ??= cfg.hitsPerRound;
    cfg.hitsPerRound = rounds()[r].hits || cfg.baseHits;
    state.hits = 0;
    state.hearts = cfg.hearts;
    state.lastId = null;
    state.ynHist = [];
    state.q = null;
    Music.play("battle", MUSIC_BPM[r] || 140);
    renderBattle();
    playFightSound();
    nextQuestion();
  }

  function heartsHtml() {
    let h = "";
    for (let i = 0; i < cfg.hearts; i++) {
      h += `<span class="heart ${i < state.hearts ? "" : "lost"}">${i < state.hearts ? "❤️" : "🖤"}</span>`;
    }
    return h;
  }

  function renderBattle() {
    const rs = rounds();
    app.innerHTML = `
      <div class="hud">
        <span class="round-tag">ROUND ${state.round + 1} / ${rs.length} ${roundInfo(rs[state.round]).icon}</span>
        <span class="hearts" id="hearts">${heartsHtml()}</span>
      </div>

      <div class="arena" id="arena">
        <span class="deco" style="left:8px">🪸</span>
        <span class="deco" style="right:8px;animation-delay:-2s">🌿</span>
        <span class="bub-a" style="left:18%;width:14px;height:14px"></span>
        <span class="bub-a" style="left:46%;width:10px;height:10px;animation-delay:-2s"></span>
        <span class="bub-a" style="left:78%;width:18px;height:18px;animation-delay:-3.5s"></span>
        <div class="boss-name" id="bossName">👹 ${bossNameOf(state.round + 1)}</div>
        <div class="hp-wrap">
          <span class="hp-label">HP</span>
          <div class="hp-bar" style="--seg:${100 / cfg.hitsPerRound}%"><div class="hp-fill" id="hpFill"></div></div>
        </div>
        <div class="hit-count" id="hitCount"></div>

        <div class="mon-stage">
          <div class="mon-bob">
            <div class="mon-act" id="monAct">${monImgTag(state.round + 1, "monImg")}</div>
          </div>
          <div class="burst" id="burst"></div>
        </div>

        <div class="heroes" id="heroes">${heroImg(HERO_A)}${heroImg(HERO_B)}</div>
        <div class="red-flash" id="redFlash"></div>
        <div class="banner" id="banner">ROUND ${state.round + 1}<br>FIGHT!</div>
      </div>

      <div id="qPanel"></div>
    `;
    updateHud();
    setTimeout(() => $("banner")?.remove(), 1650);
  }

  function updateHud() {
    const pct = ((cfg.hitsPerRound - state.hits) / cfg.hitsPerRound) * 100;
    const fill = $("hpFill");
    if (fill) {
      fill.style.width = pct + "%";
      fill.className = "hp-fill" + (pct <= 25 ? " low" : pct <= 60 ? " mid" : "");
    }
    const hc = $("hitCount");
    if (hc) hc.textContent = `⚔️ ${state.hits} / ${cfg.hitsPerRound}`;
    const hearts = $("hearts");
    if (hearts) hearts.innerHTML = heartsHtml();
    const img = $("monImg");
    if (img) {
      const k = state.hits;
      img.style.filter = `saturate(${1 - k * 0.07}) brightness(${1 - k * 0.035}) drop-shadow(0 6px 4px rgba(0,20,50,.4))`;
    }
  }

  /* ---- questions ---- */
  function makeQuestion(rd) {
        if (rd.make) return rd.make();
    const all = allEntries();
    const cand = all.filter((e) => e.item.word !== state.lastId);
    const fresh = cand.filter((e) => cfg.items.includes(e.item));
    const old = cand.filter((e) => !cfg.items.includes(e.item));
    const target = pick(old.length && Math.random() < 0.35 ? old : fresh.length ? fresh : cand.length ? cand : all);
    state.lastId = target.item.word;

    if (rd.type === "listen") {
      /* sound "a" must only match the letter a, "apple" only the apple picture,
         so the matching letter/picture of the same item never appears as a wrong answer */
      const others = all.filter((e) => e.item !== target.item);
      const firstOther = pick(others.filter((e) => e.kind !== target.kind));
      const rest = sample(
        others.filter((e) => e !== firstOther),
        Math.max(0, Math.min(cfg.optionCount, others.length + 1) - 2),
      );
      return { type: "listen", target, opts: shuffle([target, firstOther, ...rest]) };
    }
    if (rd.type === "yesno") {
      let isYes = Math.random() < 0.5;
      const h = state.ynHist;
      if (h.length >= 2 && h[h.length - 1] === h[h.length - 2]) isYes = !h[h.length - 1]; /* no 3 in a row */
      h.push(isYes);
      const sameKind = all.filter((e) => e.kind === target.kind && e.item !== target.item);
      return { type: "yesno", shown: target, isYes, asked: isYes || !sameKind.length ? target : pick(sameKind) };
    }
    /* memory: the other cards never share an item with the target, and kinds are always mixed */
    const others = shuffle(poolItems().filter((i) => i !== target.item))
      .slice(0, Math.max(1, cfg.memoryCount - 1))
      .map((i) => ({ kind: Math.random() < 0.5 ? "letter" : "pic", item: i }));
    if (others.every((o) => o.kind === target.kind)) {
      const o = pick(others);
      o.kind = o.kind === "letter" ? "pic" : "letter";
    }
    return { type: "memory", target, cards: shuffle([target, ...others]) };
  }

  const kindClass = (e) => (e.kind === "letter" ? " is-letter" : "");

  function questionHtml(q) {
    if (q.type === "memory")
      return `
        <p class="question-jp spaced" id="memMsg">👀 カードを よく みてね！</p>
        <div class="mem-timer" id="memTimer"></div>
        <div class="mem-row">
          ${q.cards
            .map(
              (c, i) =>
                `<div class="mem-card" data-i="${i}"><div class="mem-inner"><div class="mem-face mem-front${kindClass(c)}">${face(c)}</div><div class="mem-face mem-back">?</div></div></div>`,
            )
            .join("")}
        </div>
        <div id="memBox"></div>`;
    if (q.type === "listen")
      return `
        <p class="question-jp spaced">おとを きいて、おなじ ものを タップ！</p>
        <button class="speak-btn big" data-replay aria-label="Listen">🔊</button>
        <div class="k-opts">
          ${q.opts
            .map(
              (o) =>
                `<button class="opt-btn k-pic${kindClass(o)}" data-correct="${sameEntry(o, q.target)}">${face(o)}<span class="sr">${esc(entryName(o))}</span></button>`,
            )
            .join("")}
        </div>`;
    return `
      <div class="quiz-icon k-quiz${kindClass(q.shown)}">${face(q.shown)}</div>
      <p class="question-jp">${q.shown.kind === "letter" ? "もじと" : "えと"} おとは おなじ？</p>
      <button class="speak-btn big" data-replay aria-label="Listen">🔊</button>
      <div class="k-yn">
        <button class="opt-btn yn yes" data-correct="${q.isYes}">Yes!<span>○</span></button>
        <button class="opt-btn yn no" data-correct="${!q.isYes}">No!<span>✕</span></button>
      </div>`;
  }

  function setFb(text, cls) {
    const fb = $("feedback");
    if (!fb) return;
    fb.textContent = text;
    fb.className = "feedback" + (cls ? " " + cls : "");
  }

  function nextQuestion() {
    const rd = rounds()[state.round];
        if (rd.run) return rd.run({ panel: $("qPanel"), hits: state.hits, hit, miss, play: playEntry });
    const q = makeQuestion(rd);
    q.done = false;
    q.ready = false;
    state.q = q;
    const panel = $("qPanel");
    panel.innerHTML = questionHtml(q) + `<div class="feedback" id="feedback"></div>`;
    const sound = q.type === "yesno" ? q.asked : q.target;
    panel.querySelectorAll("[data-replay]").forEach((b) => (b.onclick = () => playEntry(sound)));
    if (q.type === "memory") return startMemory(q);
    panel.querySelectorAll(".opt-btn").forEach((b) => (b.onclick = () => onAnswer(b, q)));
    setTimeout(() => {
      if (state.q === q) playEntry(sound);
    }, 300);
  }

  /* ---- memory round: look a few seconds, cards flip, hear a sound, pick the card ---- */
  function startMemory(q) {
    const cards = [...document.querySelectorAll(".mem-card")];
    const timerEl = $("memTimer");
    const msg = $("memMsg");
    let left = cfg.memorySeconds;
    const tick = () => {
      if (state.q !== q) return;
      if (left > 0) {
        timerEl.textContent = "⏳ " + left;
        left--;
        setTimeout(tick, 1000);
        return;
      }
      timerEl.textContent = "";
      cards.forEach((c) => c.classList.add("hidden"));
      setTimeout(() => {
        if (state.q !== q) return;
        msg.textContent = "おとを きいて、おなじ カードを タップ！";
        $("memBox").innerHTML = `<button class="speak-btn big" id="memSay" aria-label="Listen">🔊</button>`;
        $("memSay").onclick = () => playEntry(q.target);
        cards.forEach((c) => (c.onclick = () => onMemPick(c, q)));
        q.ready = true;
        playEntry(q.target);
      }, 700);
    };
    setTimeout(tick, 400);
  }

  function onMemPick(card, q) {
    if (q.done || !q.ready || state.q !== q) return;
    q.done = true;
    const cards = [...document.querySelectorAll(".mem-card")];
    cards.forEach((c) => (c.onclick = null));
    const chosen = q.cards[Number(card.dataset.i)];

    if (sameEntry(chosen, q.target)) {
      card.classList.remove("hidden");
      card.classList.add("correct");
      return hit();
    }

    /* wrong card: it flips over to show the first monster, which attacks */
    const front = card.querySelector(".mem-front");
    front.classList.remove("is-letter");
    front.innerHTML = monImgTag(1);
    card.classList.remove("hidden");
    card.classList.add("wrong");
    if (miss()) return;
    setFb("ざんねん…！", "bad");
    setTimeout(() => {
      if (state.q !== q) return;
      const right = cards.find((c) => sameEntry(q.cards[Number(c.dataset.i)], q.target));
      if (right) {
        right.classList.remove("hidden");
        right.classList.add("correct");
      }
      playEntry(q.target);
      $("memBox").innerHTML = `<div class="btn-row" style="margin-top:6px;"><button class="btn btn-primary btn-big" id="memNext">つぎへ ▶</button></div>`;
      $("memNext").onclick = () => nextQuestion();
    }, 900);
  }

  /* picture / letter buttons + Yes / No */
  function onAnswer(btn, q) {
    if (q.done) return;
    q.done = true;
    const panel = $("qPanel");
    const btns = [...panel.querySelectorAll(".opt-btn")];
    const correctBtn = btns.find((b) => b.dataset.correct === "true");
    const isCorrect = btn.dataset.correct === "true";
    btns.forEach((b) => {
      b.disabled = true;
      b.onclick = null;
    });
    correctBtn.classList.add("correct");

    if (isCorrect) return hit();
    btn.classList.add("wrong");
    if (miss()) return;
    setFb("ざんねん…！ ひかる ボタンを タップ！", "bad");
    playEntry(q.type === "yesno" ? q.shown : q.target);
    correctBtn.disabled = false;
    correctBtn.classList.add("tap-me");
    correctBtn.onclick = () => nextQuestion();
  }

  /* ---- hit / miss ---- */
  function hit() {
    state.hits++;
    playHitSound();
    setFb(pick(PRAISE), "good");
    hitMonster();
    updateHud();
    setTimeout(() => {
      if (state.hits >= cfg.hitsPerRound) roundWon();
      else nextQuestion();
    }, 1100);
  }

  /* returns true when the game is over (no hearts left) */
  function miss() {
    state.wrongTotal++;
    state.hearts--;
    playRoarSound();
    monsterAttack();
    updateHud();
    if (state.hearts <= 0) {
      setFb("Oh no!", "bad");
      setTimeout(showGameOver, 1200);
      return true;
    }
    return false;
  }

  /* ---- effects ---- */
  function hitMonster() {
    const burst = $("burst");
    restartAnim($("monAct"), "hit");
    if (burst) {
      burst.textContent = pick(HIT_WORDS);
      restartAnim(burst, "go");
    }
    restartAnim($("heroes"), "cheer");
  }

  function monsterAttack() {
    restartAnim($("monAct"), "lunge");
    restartAnim($("arena"), "shake");
    restartAnim($("redFlash"), "go");
    restartAnim($("heroes"), "hurt");
    const hearts = $("hearts");
    if (hearts) {
      const el = hearts.children[state.hearts]; // the heart that just broke
      if (el) restartAnim(el, "pop");
    }
  }

  function swapMonster(n) {
    const act = $("monAct");
    act.innerHTML = monImgTag(n, "monImg");
    const bn = $("bossName");
    if (bn) bn.textContent = "👹 " + bossNameOf(n);
    restartAnim(act, "popin");
  }

  /* ---- round / game flow ---- */
  function roundWon() {
    Music.stop();
    stopVoice();
    const panel = $("qPanel");
    const isFinal = state.round >= rounds().length - 1;
    state.q = null;

    if (!isFinal) {
      playRoundClearSound();
      swapMonster(state.round + 2);
      panel.innerHTML = `
        <div class="result-panel">
          <div class="big">ROUND ${state.round + 1} CLEAR! ⭐</div>
          <p class="jp center-text" style="margin-bottom:8px;">
            モンスターが よわく なってきた！<br>
            つぎも がんばろう！
          </p>
          <div class="btn-row" style="margin-top:6px;">
            <button class="btn btn-primary btn-big" id="nextRoundBtn">
              Round ${state.round + 2}!<small>つぎへ！</small>
            </button>
          </div>
        </div>`;
      $("nextRoundBtn").onclick = () => {
        state.round += 1;
        state.screen = "explain";
        render();
      };
    } else {
      playWinFanfare();
      swapMonster(rounds().length + 1);
      $("hitCount").textContent = "💥 K.O.!";
      launchConfetti(30);
      panel.innerHTML = `
        <div class="result-panel">
          <div class="big">YOU WIN! 🎉</div>
          <p class="jp center-text" style="margin-bottom:8px;">モンスターを やっつけた！ やったね！</p>
          <div class="btn-row" style="margin-top:6px;">
            <button class="btn btn-primary btn-big" id="winBtn">Next</button>
          </div>
        </div>`;
      $("winBtn").onclick = () => {
        state.screen = "victory";
        render();
      };
    }
  }

  function showGameOver() {
    Music.stop();
    stopVoice();
    playGameOverSound();
    state.q = null;
    const panel = $("qPanel");
    panel.innerHTML = `
      <div class="result-panel">
        <div class="big">Oh no! 😵</div>
        <p class="jp center-text" style="margin-bottom:8px;">
          ハートが なくなったよ。<br>
          だいじょうぶ！ もういちど やってみよう！
        </p>
        <div class="btn-row" style="margin-top:6px;">
          <button class="btn btn-primary btn-big" id="retryRoundBtn">Try Again!</button>
        </div>
      </div>`;
    $("retryRoundBtn").onclick = () => startRound(state.round);
  }

  /* ---------------- 4. victory ---------------- */
  function launchConfetti(n) {
    document.querySelector(".confetti")?.remove();
    const box = document.createElement("div");
    box.className = "confetti";
    const bits = ["🫧", "⭐", "🌟", "🐠", "🐚", "🎉"];
    for (let i = 0; i < n; i++) {
      const s = document.createElement("span");
      s.textContent = pick(bits);
      s.style.left = Math.random() * 100 + "%";
      s.style.animationDuration = 2.5 + Math.random() * 2.5 + "s";
      s.style.animationDelay = Math.random() * 1.5 + "s";
      s.style.fontSize = 1.2 + Math.random() * 1.2 + "rem";
      box.appendChild(s);
    }
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 7000);
  }

  function renderVictory() {
    const w = state.wrongTotal;
    const starCount = w <= 2 ? 3 : w <= 5 ? 2 : 1;
    const stars = [0, 1, 2].map((i) => `<span>${i < starCount ? "⭐" : "☆"}</span>`).join("");

    app.innerHTML = `
      <div class="victory-title">VICTORY!</div>
      <img class="victory-mon" src="${monSrc(rounds().length + 1)}" alt="" onerror="this.style.display='none'" />
      <div class="stars">${stars}</div>
      <div class="result-row">
        <img src="${cfg.imgPath}${HERO_A}.png" class="result-icon" alt="" onerror="this.style.display='none'" />
        <div class="en" style="font-size:1.3rem;text-align:center;">Thank you!</div>
        <img src="${cfg.imgPath}${HERO_B}.png" class="result-icon" alt="" style="animation-delay:.25s" onerror="this.style.display='none'" />
      </div>
      <p class="result-msg">
        ケビンと サミは モンスターに かったよ。<br>
        ありがとう！ あなたは ゆうしゃ です！<br>
        <span class="en">まちがい： ${w} かい</span>
      </p>
      <div class="btn-row">
        <button class="btn btn-primary" id="againBtn">もういちど たたかう</button>
      </div>
    `;
    launchConfetti(40);
    $("againBtn").onclick = () => {
      resetAll();
      state.screen = "study";
      render();
    };
  }

  /* ---------------- word list for the whole book ----------------
     Battle.words("a d j m") gives the items for those letters, so a unit page only lists letters.
     img = picture file names tried in order (../images/<name>.png); sound = <letter>.m4a in the audio folder;
     tts = what the built-in voice says if the .m4a can't be played. */
  const LEX = {};
  [
    ["a", "apple", ["a"], "ah"],
    ["b", "banana", ["b", "banana"], "buh"],
    ["c", "cookie", ["c"], "kuh"],
    ["d", "dog", ["d", "dog"], "duh"],
    ["e", "elephant", ["e"], "eh"],
    ["f", "fish", ["f"], "fuh"],
    ["g", "gorilla", ["g"], "guh"],
    ["h", "hat", ["h", "hat"], "huh"],
    ["i", "iguana", ["i"], "ih"],
    ["j", "jam", ["j", "jam"], "juh"],
    ["k", "kiwi", ["k"], "kuh"],
    ["l", "lemon", ["l", "lemon"], "luh"],
    ["m", "melon", ["m"], "mm"],
    ["n", "nose", ["n"], "nn"],
    ["o", "octopus", ["o"], "ah"],
    ["p", "panda", ["p"], "puh"],
    ["q", "question", ["q"], "kwuh"],
    ["r", "rabbit", ["r"], "ruh"],
    ["s", "sun", ["s", "sun"], "sss"],
    ["t", "ten", ["t", "10"], "tuh"],
    ["u", "umbrella", ["u"], "uh"],
    ["v", "violin", ["v"], "vuh"],
    ["w", "window", ["w"], "wuh"],
    ["x", "fox", ["x", "fox"], "ks"],
    ["y", "yo-yo", ["y"], "yuh"],
    ["z", "zebra", ["z"], "zuh"],
  ].forEach(([letter, word, img, tts]) => {
    LEX[letter] = { letter, word, img, sound: letter + ".m4a", tts };
  });
  const words = (letters) =>
    String(letters)
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((l) => LEX[l]);

  /* ---------------- public: start the game ---------------- */
  function start(userCfg) {
    cfg = { ...DEFAULTS, ...userCfg };
    app = $("app");
    addSea();
    Music.addMuteButton();
    resetAll();
    /* load the phonics clips now so they play instantly later */
    poolItems().forEach((it) => {
      if (it.sound) loadBuf(it.sound);
      if (it.wordSound) loadBuf(it.wordSound);
    });
    render();
  }

  return { start, imgFail, words };
})();