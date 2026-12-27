// White unless someone chose dark before. Runs in the head, so the page never flashes.
(() => {
  const root = document.documentElement;
  const saved = () => { try { return localStorage.getItem("theme"); } catch { return null; } };
  if (saved() === "dark") root.dataset.theme = "dark";
  document.addEventListener("click", (e) => {
    if (!e.target.closest?.("#theme")) return;
    const dark = root.dataset.theme !== "dark";
    if (dark) root.dataset.theme = "dark"; else delete root.dataset.theme;
    try { localStorage.setItem("theme", dark ? "dark" : "light"); } catch {}
  });
})();
