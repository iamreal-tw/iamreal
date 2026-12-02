// The home page's deck of example cards and its row of cards at the end
// (design/copy/home.md). Without this script the deck is three cards fanned
// out and the row is slid with a finger all the same.
//
// The deck: every card has a place and an angle of its own (the style sheet's,
// by its place in the deck) and stays there. The top one is dragged left or
// right and, let go far enough, flies off; the cards under it do not move, and
// one more shows at its own place. A card thrown does not come back. Under the
// last one is the empty card with the button.
"use strict";
(() => {
  const THROW_PX = 70;
  const SHOWN = 3;

  const fan = document.querySelector(".fan");
  const box = fan && fan.querySelector(".cards");
  if (fan && box) {
    const cards = Array.from(box.children);
    let top = 0;
    const lay = () => {
      cards.forEach((card, i) => {
        card.classList.toggle("gone", i < top);
        card.classList.toggle("under", i >= top + SHOWN);
        card.classList.toggle("top", i === top);
      });
      fan.classList.toggle("near", top > cards.length - SHOWN);
      fan.classList.toggle("empty", top >= cards.length);
    };
    fan.classList.add("deck");
    lay();

    let held = null;
    let startX = 0;
    let dx = 0;
    box.addEventListener("pointerdown", (e) => {
      if (top >= cards.length || held !== null || (e.pointerType === "mouse" && e.button !== 0)) return;
      held = cards[top];
      startX = e.clientX;
      dx = 0;
      held.classList.add("drag");
      held.setPointerCapture(e.pointerId);
    });
    box.addEventListener("pointermove", (e) => {
      if (held === null) return;
      dx = e.clientX - startX;
      held.style.transform = `translate(${dx}px, ${Math.abs(dx) * -0.05}px) rotate(${dx / 18}deg)`;
    });
    const letGo = () => {
      if (held === null) return;
      const card = held;
      held = null;
      card.classList.remove("drag");
      card.style.transform = "";
      if (Math.abs(dx) > THROW_PX) {
        card.classList.add(dx > 0 ? "right-off" : "left-off");
        top += 1;
        lay();
      }
    };
    box.addEventListener("dragstart", (e) => e.preventDefault());
    box.addEventListener("pointerup", letGo);
    box.addEventListener("pointercancel", letGo);
    // By the keyboard nothing is dragged: reaching the button shows the empty card.
    const next = fan.querySelector(".next");
    if (next) {
      next.addEventListener("focusin", () => {
        top = cards.length;
        lay();
      });
    }
  }

  // The row at the end begins at its middle, and a mouse drags it.
  const row = document.querySelector(".end .row .cards");
  if (row) {
    const middle = () => {
      row.scrollLeft = (row.scrollWidth - row.clientWidth) / 2;
    };
    middle();
    addEventListener("load", middle, { once: true });
    row.addEventListener("dragstart", (e) => e.preventDefault());
    let from = null;
    row.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      from = { x: e.clientX, left: row.scrollLeft };
      row.setPointerCapture(e.pointerId);
      row.classList.add("drag");
    });
    row.addEventListener("pointermove", (e) => {
      if (from !== null) row.scrollLeft = from.left - (e.clientX - from.x);
    });
    const stop = () => {
      from = null;
      row.classList.remove("drag");
    };
    row.addEventListener("pointerup", stop);
    row.addEventListener("pointercancel", stop);
  }
})();
