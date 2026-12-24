"use strict";
const pageSize = 100;
const pageStates = new Map();
function pageOf(box, data, key, signature, redraw) {
  const sig = JSON.stringify(signature);
  let s = pageStates.get(key);
  if (!s || s.sig !== sig) {
    s = { sig, page: 0, top: 0 };
    pageStates.set(key, s);
  }
  const total = data.length;
  const last = Math.max(0, Math.ceil(total / pageSize) - 1);
  if (s.page > last) {
    s.page = last;
    s.top = 0;
  }
  const start = s.page * pageSize;
  const previous = box.previousElementSibling;
  if (previous?.classList.contains("paging")) previous.remove();
  box.onscroll = () => {
    if (box.isConnected) s.top = box.scrollTop;
  };
  queueMicrotask(() => {
    if (box.isConnected) box.scrollTop = s.top;
  });
  if (total > pageSize) {
    const bar = document.createElement("div");
    bar.className = "paging";
    bar.innerHTML =
      '<span role="status">' +
      (start + 1) +
      "–" +
      Math.min(total, start + pageSize) +
      " de " +
      total +
      '</span><button type="button" aria-label="Página anterior">‹</button><span aria-label="Página atual">' +
      (s.page + 1) +
      "/" +
      (last + 1) +
      '</span><button type="button" aria-label="Próxima página">›</button>';
    const [prev, next] = bar.querySelectorAll("button");
    prev.disabled = !s.page;
    next.disabled = s.page === last;

    const move = (n, sel) => {
      s.page = n;
      s.top = 0;
      redraw();
      const target =
        bar.parentElement ||
        document.getElementById(box.id)?.previousElementSibling ||
        box.previousElementSibling;
      if (target?.classList.contains("paging"))
        (
          target.querySelector(sel + ":not(:disabled)") ||
          target.querySelector("button:not(:disabled)")
        )?.focus({ preventScroll: true });
    };
    prev.onclick = () => move(s.page - 1, "button:first-of-type");
    next.onclick = () => move(s.page + 1, "button:last-of-type");
    box.before(bar);
  }
  return data.slice(start, start + pageSize);
}
// Keep checked controls in the form even when their page is hidden.
function pageNodes(box, nodes, matches, key, query) {
  const visible = new Set(
    pageOf(box, matches, key, query, () =>
      pageNodes(box, nodes, matches, key, query),
    ),
  );
  for (const node of nodes) node.hidden = !visible.has(node);
}
