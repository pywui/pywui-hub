// The film of an app, over its picture, while someone points at it or reaches it with the keyboard.
(() => {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || navigator.connection?.saveData) return;
  let card, film, timer;
  const stop = () => {
    clearTimeout(timer);
    film?.remove();
    card = film = undefined;
  };
  const start = (e) => {
    if (e.pointerType === "touch") return;
    const next = e.target.closest?.(".apps li");
    if (next === card) return;
    stop();
    const place = next?.querySelector("[data-film]");
    if (!place) return;
    card = next;
    // not for a pointer that only passes
    timer = setTimeout(() => {
      film = Object.assign(document.createElement("video"), { muted: true, loop: true, playsInline: true, src: place.dataset.film });
      film.onplaying = (e) => e.target.classList.add("on");
      place.append(film);
      film.play().catch(() => {});
    }, 120);
  };
  addEventListener("pointerover", start);
  addEventListener("focusin", start);
  document.addEventListener("pointerleave", stop);
  addEventListener("click", stop);
})();
