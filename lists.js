"use strict";
const pageStates = new Map();
function pageOf(box, data, key, signature, redraw) {
  const sig = JSON.stringify(signature);
  let s = pageStates.get(key);
  if (!s || s.sig !== sig) {
    s = { sig, size: s?.size || 10, page: 0, top: 0 };
    pageStates.set(key, s);
  }
  const total = data.length;
  const last = Math.max(0, Math.ceil(total / s.size) - 1);
  if (s.page > last) {
    s.page = last;
    s.top = 0;
  }
  const start = s.page * s.size;
  const previous = box.previousElementSibling;
  if (previous?.classList.contains("paging")) previous.remove();
  box.onscroll = () => {
    if (box.isConnected) s.top = box.scrollTop;
  };
  queueMicrotask(() => {
    if (box.isConnected) box.scrollTop = s.top;
  });
  if (total > 10) {
    const bar = document.createElement("div");
    bar.className = "paging";
    bar.innerHTML =
      '<span role="status">' +
      (start + 1) +
      "–" +
      Math.min(total, start + s.size) +
      " de " +
      total +
      '</span><select aria-label="Itens por página">' +
      [10, 20, 50].map((n) => "<option>" + n + "</option>").join("") +
      '</select><button type="button" aria-label="Página anterior">‹</button><span aria-label="Página atual">' +
      (s.page + 1) +
      "/" +
      (last + 1) +
      '</span><button type="button" aria-label="Próxima página">›</button>';
    const [prev, next] = bar.querySelectorAll("button"),
      size = bar.querySelector("select");
    prev.disabled = !s.page;
    next.disabled = s.page === last;
    size.value = s.size;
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
          target.querySelector("select")
        )?.focus({ preventScroll: true });
    };
    prev.onclick = () => move(s.page - 1, "button:first-of-type");
    next.onclick = () => move(s.page + 1, "button:last-of-type");
    size.onchange = (e) => {
      e.stopPropagation();
      s.size = Number(size.value);
      move(0, "select");
    };
    size.oninput = (e) => e.stopPropagation();
    box.before(bar);
  }
  return data.slice(start, start + s.size);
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
