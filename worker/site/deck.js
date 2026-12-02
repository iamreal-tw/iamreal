// The home page's deck of example cards and its row of cards at the end
// (design/copy/home.md). Without this script the deck is three cards fanned
// out and the row is slid with a finger all the same.
//
// The deck: every card has its place and angle (the style sheet's, by its
// place in the deck) and stays there, and none changes size. The top one is
// dragged left or right and, let go far enough, flies off; the cards under it
// do not move, and the edge of one it hid shows. A card thrown does not come back. Under the
// last one is the empty card with the button.
"use strict";
(() => {
  const THROW_PX = 70;

  const fan = document.querySelector(".fan");
  const box = fan && fan.querySelector(".cards");
  if (fan && box) {
    const cards = Array.from(box.children);
    let top = 0;
    const lay = () => {
      cards.forEach((card, i) => {
        card.classList.toggle("gone", i < top);
        card.classList.toggle("top", i === top);
      });
      fan.classList.toggle("empty", top >= cards.length);
    };
    fan.classList.add("deck");
    lay();

    let held = null;
    let pointer = null;
    let place = "";
    let startX = 0;
    let dx = 0;
    box.addEventListener("pointerdown", (e) => {
      if (top >= cards.length || held !== null || (e.pointerType === "mouse" && e.button !== 0)) return;
      const at = cards[top].getBoundingClientRect();
      if (e.clientX < at.left || e.clientX > at.right || e.clientY < at.top || e.clientY > at.bottom) return;
      held = cards[top];
      pointer = e.pointerId;
      // The card's own place and angle, which the drag is added to.
      const own = getComputedStyle(held).transform;
      place = own === "none" ? "" : own;
      startX = e.clientX;
      dx = 0;
      held.classList.add("drag");
      held.setPointerCapture(e.pointerId);
    });
    box.addEventListener("pointermove", (e) => {
      if (held === null || e.pointerId !== pointer) return;
      dx = e.clientX - startX;
      held.style.transform = `translate(${dx}px, ${Math.abs(dx) * -0.05}px) ${place} rotate(${dx / 18}deg)`;
    });
    const letGo = (e, thrown) => {
      if (held === null || e.pointerId !== pointer) return;
      const card = held;
      held = null;
      card.classList.remove("drag");
      card.style.transform = "";
      if (thrown && Math.abs(dx) > THROW_PX) {
        card.classList.add(dx > 0 ? "right-off" : "left-off");
        top += 1;
        lay();
      }
    };
    box.addEventListener("dragstart", (e) => e.preventDefault());
    box.addEventListener("pointerup", (e) => letGo(e, true));
    // A drag the browser took away throws nothing: the card goes back.
    box.addEventListener("pointercancel", (e) => letGo(e, false));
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
    // Once more when the pictures are in, unless the row was slid meanwhile.
    const begun = row.scrollLeft;
    addEventListener("load", () => row.scrollLeft === begun && middle(), { once: true });
    row.classList.add("mouse");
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
