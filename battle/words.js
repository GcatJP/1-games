/* Adventure Island 1 word units. Needs battle.js and battle.css (same folder). */
const WordUnit = (unit) => {
  const UNITS = {
    3: "cat hat", 5: "dad jam", 7: "bag fan", 11: "vet pen red", 13: "web leg yes",
    17: "sit six pin", 19: "pig kid zip", 23: "dog fox hot", 24: "box mom hop",
    28: "cup sun run", 29: "bug bus cut", 31: "hand desk swim pink frog drum",
  };
  /* picture file names to try first (from the phonics units) */
  const ALT = { hat: "h", jam: "j", dog: "d", fox: "x", sun: "s", desk: "desk32" };
  const make = (word) => ({ letter: word, word, img: ALT[word] ? [ALT[word], word] : [word] });

  const items = UNITS[unit].split(" ").map(make);
  const previous = Object.keys(UNITS)
    .filter((n) => Number(n) < unit)
    .flatMap((n) => UNITS[n].split(" "))
    .map(make);
  const extras = previous.concat(
    [["apple", "a"], ["cookie", "c"], ["ten", "t"]].map(([word, img]) => ({ letter: word, word, img: [img] })),
  );
  const LETTERS = {};
  Battle.words("a b c d e f g h i j k l m n o p q r s t u v w x y z").forEach((l) => (LETTERS[l.letter] = l));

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
  </style>`);

  const shuffle = (a) => a.map((v) => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map((p) => p[1]);
  const pic = (item) => ({ kind: "pic", item });
  const either = (item) => ({ kind: Math.random() < 0.5 ? "letter" : "pic", item });

  /* every unit word comes up once before any repeats, never twice in a row */
  let bag = [];
  let last = null;
  const nextTarget = () => {
    if (!bag.length) bag = shuffle(items);
    if (bag[0] === last) bag.push(bag.shift());
    return (last = bag.shift());
  };

  /* round 1: the unit words (picture OR word), 4 buttons, topped up with older pictures if the unit is small */
  const listenQ = () => {
    const target = either(nextTarget());
    const others = shuffle(items.filter((i) => i !== target.item)).slice(0, 3).map(either);
    const fill = shuffle(extras).slice(0, Math.max(0, 3 - others.length)).map(pic);
    return { type: "listen", target, opts: shuffle([target, ...others, ...fill]) };
  };

  /* round 3: 3 cards, mixing pictures and words */
  const memoryQ = () => {
    const t = nextTarget();
    const target = either(t);
    const cards = [target, ...shuffle(items.filter((i) => i !== t)).slice(0, 2).map(either)];
    if (cards.length < 3) cards.push(pic(shuffle(extras)[0]));
    if (cards.every((c) => c.kind === "pic")) cards[0].kind = "letter";
    if (cards.every((c) => c.kind === "letter")) cards[0].kind = "pic";
    return { type: "memory", target, cards: shuffle(cards) };
  };

  /* round 2: spell the unit words + 1 older word */
  let queue = [];
  const spell = ({ panel, hits, hit, miss, play }) => {
    if (hits === 0) queue = shuffle([...items, shuffle(previous)[0]]);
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
  const first = items[0].word[0];
  Battle.start({
    items,
    heading: "ことばを おぼえよう！",
    topicJp: items.map((i) => i.word).join("・"),
    rounds: [
      { type: "listen", make: listenQ },
      {
        type: "spell",
        hits: items.length + 1,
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