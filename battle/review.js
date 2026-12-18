/* Adventure Island 1 review units (4 rounds). Needs battle.js and battle.css. */
const ReviewUnit = (unit) => {
  /* [phonics letters, words] */
  const UNITS = {
    8: ["a c h t d j m b f g n", "cat hat dad jam bag fan"],
    14: ["e r v p l s w y", "vet pen red web leg yes"],
    20: ["i s x t k d z", "sit six pin pig kid zip"],
    25: ["o f m h", "dog fox hot box mom hop"],
    30: ["u s q r", "cup sun run bug bus cut"],
    32: ["", "cat pen six fox sun bug hand desk swim pink frog drum"],
  };
  const ALT = { hat: "h", jam: "j", dog: "d", fox: "x", sun: "s", desk: "desk32" };
  const words = UNITS[unit][1].split(" ").map((word) =>
    ({ letter: word, word, img: ALT[word] ? [ALT[word], word] : [word] }));
  const phonics = Battle.words(UNITS[unit][0]);
  const all = words.concat(phonics);
  const LETTERS = {};
  Battle.words("a b c d e f g h i j k l m n o p q r s t u v w x y z").forEach((l) => (LETTERS[l.letter] = l));

  /* if there is no 5th monster picture, use the 4th */
  document.addEventListener("error", (e) => {
    const img = e.target;
    if (img.tagName === "IMG" && /mon5\.png$/.test(img.src)) {
      img.removeAttribute("onerror");
      img.src = img.src.replace("mon5.png", "mon4.png");
    }
  }, true);

  document.head.insertAdjacentHTML("beforeend", `<style>
    .letter-tile { font-size: clamp(2.2rem, 10vw, 3.4rem); }
    .icon-box .letter-tile { font-size: clamp(1.4rem, 6vw, 2.2rem); }
    .mem-face .letter-tile { font-size: clamp(1.5rem, 7.5vw, 2.8rem); }
    .demo-tile .letter-tile { font-size: 1.5rem; }
    .spell-row { display: flex; justify-content: center; gap: 8px; margin: 10px 0; }
    .slot, .drag { width: min(76px, 17vw); height: min(76px, 17vw); flex-shrink: 0; border-radius: 14px; display: flex;
      align-items: center; justify-content: center; font: 700 min(2.8rem, 11vw) var(--font-chalk); color: var(--trench); }
    .slot { border: 4px dashed var(--lagoon); background: #e3f7fd; }
    .slot.full { border: 4px solid #1f7a39; background: #e3f6e6; }
    .drag { border: 4px solid var(--trench); background: var(--sun); box-shadow: 0 4px 0 var(--trench);
      touch-action: none; user-select: none; -webkit-user-select: none; cursor: grab; position: relative; z-index: 5; }
    .drag.used { visibility: hidden; }
    .intro-rounds { grid-template-columns: repeat(2, 1fr); }
  </style>`);

  const shuffle = (a) => a.map((v) => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map((p) => p[1]);
  const either = (item) => ({ kind: Math.random() < 0.5 ? "letter" : "pic", item });

  /* questions come from one shuffled bag, so everything gets a turn */
  let bag = [];
  let last = "";
  const nextItem = () => {
    if (!bag.length) bag = shuffle(all);
    if (bag[0].word === last) bag.push(bag.shift());
    const item = bag.shift();
    last = item.word;
    return item;
  };
  /* n other items, never sharing a picture or word with each other or the answer */
  const othersFor = (item, n) => {
    const used = new Set([item.word]);
    return shuffle(all).filter((i) => !used.has(i.word) && used.add(i.word)).slice(0, n);
  };
  /* a mix of pictures and text */
  const mix = (entries) => {
    if (entries.every((e) => e.kind === entries[0].kind))
      entries[1].kind = entries[0].kind === "pic" ? "letter" : "pic";
    return shuffle(entries);
  };

  const listenQ = () => {
    const target = either(nextItem());
    return { type: "listen", target, opts: mix([target, ...othersFor(target.item, 3).map(either)]) };
  };

  let answers = [];
  const yesnoQ = () => {
    const shown = either(nextItem());
    let isYes = Math.random() < 0.5;
    if (answers[0] === isYes && answers[1] === isYes) isYes = !isYes;
    answers = [isYes, answers[0]];
    const asked = isYes ? shown : { kind: shown.kind, item: othersFor(shown.item, 1)[0] };
    return { type: "yesno", shown, isYes, asked };
  };

  const memoryQ = () => {
    const item = nextItem();
    const cards = [item, ...othersFor(item, 2)].map(either);
    const target = cards[0];
    return { type: "memory", target, cards: mix(cards) };
  };

  /* drag and drop: 6 words, repeating only if the unit has fewer */
  let queue = [];
  const spell = ({ panel, hits, hit, miss, play }) => {
    if (hits === 0) {
      queue = shuffle(words);
      while (queue.length < 6) queue = queue.concat(shuffle(words));
    }
    const item = queue[hits];
    const word = item.word;
    let mixed = shuffle([...word]);
    while (mixed.join("") === word) mixed = shuffle(mixed);

    panel.innerHTML = `
      <div class="quiz-icon"><img src="../images/${item.img[0]}.png" alt=""
        data-alts="${item.img.slice(1).join(",")}" onerror="Battle.imgFail(this)"></div>
      <p class="question-jp">もじを うごかして、ことばを つくろう！</p>
      <button class="speak-btn big" aria-label="Listen">🔊</button>
      <div class="spell-row">${[...word].map((l) => `<div class="slot" data-l="${l}"></div>`).join("")}</div>
      <div class="spell-row">${mixed.map((l) => `<div class="drag" data-l="${l}">${l}</div>`).join("")}</div>
      <div class="feedback" id="feedback"></div>`;

    const say = () => play({ kind: "pic", item });
    panel.querySelector(".speak-btn").onclick = say;
    setTimeout(say, 300);

    let placed = 0;
    let over = false;
    panel.querySelectorAll(".drag").forEach((tile) => {
      let start = null;
      const reset = () => { start = null; tile.style.transform = ""; };
      tile.onpointerdown = (e) => {
        if (over) return;
        start = { x: e.clientX, y: e.clientY };
        tile.setPointerCapture(e.pointerId);
        play({ kind: "letter", item: LETTERS[tile.dataset.l] });
      };
      tile.onpointermove = (e) => {
        if (start) tile.style.transform = `translate(${e.clientX - start.x}px, ${e.clientY - start.y}px) scale(1.1)`;
      };
      tile.onpointercancel = reset;
      tile.onpointerup = (e) => {
        if (!start) return;
        reset();
        const slot = [...panel.querySelectorAll(".slot:not(.full)")].find((s) => {
          const r = s.getBoundingClientRect();
          return e.clientX > r.left - 6 && e.clientX < r.right + 6 && e.clientY > r.top - 16 && e.clientY < r.bottom + 16;
        });
        if (!slot || over) return;
        if (slot.dataset.l !== tile.dataset.l) { over = miss(); return; }
        slot.textContent = tile.dataset.l;
        slot.classList.add("full");
        tile.classList.add("used");
        if (++placed === word.length) {
          over = true;
          setTimeout(say, 500);
          setTimeout(hit, 1300);
        }
      };
    });
  };

  const tile = (t) => `<div class="demo-tile"><span class="letter-tile">${t}</span></div>`;
  const first = words[0].word[0];
  Battle.start({
    items: words,
    review: phonics,
    hitsPerRound: 6,
    heading: "ふくしゅう しよう！",
    topicJp: "ならった おと と ことば",
    rounds: [
      { type: "listen", make: listenQ },
      { type: "yesno", make: yesnoQ },
      {
        type: "spell",
        run: spell,
        info: {
          icon: "🔤",
          short: "ことばを つくる",
          title: "🔤 Make the word!",
          lines: ["えを みて、おとを きいてね。", "もじを うごかして、ことばを つくろう！"],
          say: "えを みて、おとを きいてね。 もじを うごかして、ことばを つくろう！",
        },
        demo: `<div class="demo">${tile(first)}<div class="demo-ear">👆</div><div class="demo-arrow">➜</div>${tile(first)}${tile("")}${tile("")}</div>`,
      },
      { type: "memory", make: memoryQ },
    ],
  });
};