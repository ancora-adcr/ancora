"use strict";
let book,
  teamId,
  criteria = {},
  generation = 0;
const kindsCash = {
  in: "A receber",
  out: "A pagar",
  reserve: "Verba reservada",
  goods: "Doação em produtos",
  credit: "Crédito autorizado",
  initial: "Dinheiro inicial",
  bank: "Pix inicial",
  deposit: "Dinheiro para Pix",
  withdraw: "Pix para dinheiro",
};
const eventsCash = {
  pay: "Pagamento",
  proof: "Comprovante",
  verify: "Pix conferido",
  dispute: "Divergência",
  reverse: "Estorno",
  close: "Fechamento",
  next: "Novo período",
  reopen: "Reabertura",
  category: "Categoria",
};
const statesCash = {
  waiting: "Aguardando comprovante",
  proof: "Pix com comprovante",
  verify: "Pix conferido",
  dispute: "Pix divergente",
  reverse: "Estornado",
};
const price = (v) =>
  (v / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
function cents(v) {
  const x = String(v || "0")
    .trim()
    .replace(",", ".");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(x))
    throw Error("Confira os valores em reais.");
  return Math.round(Number(x) * 100);
}
const day = (v) =>
  new Date(v).toLocaleDateString("sv-SE", { timeZone: "America/Fortaleza" });
const dateBR = (v) => v?.split("-").reverse().join("/") || "";
const money = (title, key, v = "", required = false) =>
  input(
    title,
    key,
    v === "" ? "" : (v / 100).toFixed(2).replace(".", ","),
    'inputmode="decimal" placeholder="0,00" ' + (required ? "required" : ""),
  );
const fin = (title, act, id = "", cls = "") =>
  btn(title, "fin-" + act, id, cls);
const permits = (r) => admin || model?.rights?.[teamId]?.includes(r);
const peopleCash = () => list("person").filter((p) => associated(p, teamId));
const getEntry = (id) => book.rows.find((x) => x.id === id);
const titleCash = (x) =>
  x.details.note ||
  (x.op === "pay"
    ? x.details.type === "out"
      ? "Pagamento"
      : "Recebimento"
    : eventsCash[x.op]) ||
  kindsCash[x.details.type];
const billOpen = (x) =>
  x.op === "bill" &&
  x.remaining > 0 &&
  ["in", "out", "credit"].includes(x.details.type);
const personCash = (x) =>
  x.details.person ? label(x.details.person) : x.details.supplier || "";
const categories = () =>
  [
    ...new Set([
      "Doação",
      "Reembolso",
      "Despesa",
      "Cantina",
      "Mensalidade",
      "Fardamento",
      ...book.rows.filter((x) => x.op === "category").map(titleCash),
    ]),
  ].map((name) => ({ id: name, name }));
function resetCash() {
  generation++;
  book = null;
  teamId = null;
  criteria = {};
}
async function cashRpc(op, body = {}) {
  const { error, data } = await db.rpc("caixa", { t: teamId, op, body });
  if (error) {
    if (/Acesso não autorizado|Sem permissão neste caixa/.test(error.message)) {
      resetCash();
      panel.close();
      route = "home";
      draw();
      await load();
    }
    throw Error(
      error.code === "P0001"
        ? error.message
        : "Sem confirmação. Tente novamente com os mesmos dados.",
    );
  }
  return data;
}
async function refreshCash() {
  if (!teamId || route !== "cash" || panel.open || !model) return;
  const gen = ++generation;
  try {
    const result = await cashRpc("read", { rev: book?.rev });
    if (gen !== generation || route !== "cash" || panel.open || !$("#cash"))
      return;
    if (!result.same) {
      book = result;
      paintCash();
    }
    if ($("#sync")) $("#sync").textContent = "";
  } catch (e) {
    if ($("#sync")) $("#sync").textContent = e.message;
    else toast(e.message);
  }
}
function showCash() {
  const teams = list("team").filter(
    (t) => admin || model.rights?.[t.id]?.includes("finance"),
  );
  if (!teams.length) {
    resetCash();
    $("#cash").innerHTML = admin
      ? btn("Cadastrar ministério", "go", "team", "primary")
      : "Sem caixa disponível";
    return;
  }
  if (!teams.some((t) => teamId === t.id)) {
    resetCash();
    teamId = teams[0].id;
  }
  $("#cash").innerHTML =
    '<div class="line"><h2>Caixa</h2>' +
    select("", "scope", teams, teamId) +
    '</div><p id="sync" role="status">Atualizando…</p><div id="ledger"></div>';
  const s = $("[name=scope]");
  s.options[0].remove();
  s.setAttribute("aria-label", "Ministério");
  s.onchange = () => {
    resetCash();
    teamId = s.value;
    showCash();
  };
  if (book) paintCash();
  refreshCash();
}
setInterval(() => {
  if (
    !document.hidden &&
    !busy &&
    typeof route !== "undefined" &&
    route === "cash"
  )
    refreshCash();
}, 8000);
window.addEventListener("online", () => refreshCash());
function balance(kind) {
  return book.rows.reduce(
    (s, x) =>
      s + (x.details.type === kind && x.op === "bill" ? x.remaining || 0 : 0),
    0,
  );
}
function matchCash(x) {
  const f = criteria,
    d = x.details,
    dt = day(x.at_time);
  const related = [
    x,
    ...(d.lines || []).map((l) => getEntry(l.id)),
    getEntry(d.target),
  ].filter(Boolean);
  return (
    (!f.from || dt >= f.from) &&
    (!f.to || dt <= f.to) &&
    (!f.person || related.some((y) => y.details.person === f.person)) &&
    (!f.category || related.some((y) => y.details.category === f.category)) &&
    (!f.q ||
      related.some((y) =>
        Number.isFinite(
          personRank(
            [
              titleCash(y),
              personInfo(find(y.details.person)),
              personCash(y),
              y.details.reference,
              y.details.supplier,
            ].join(" "),
            f.q,
          ),
        ),
      )) &&
    (!f.tab ||
      {
        open: billOpen(x),
        pix: x.pix !== 0,
        cash: x.cash !== 0,
        in: billOpen(x) && d.type === "in",
        out: billOpen(x) && d.type === "out",
        close: x.op === "close",
        review:
          x.pix && ["proof", "waiting", "dispute", "ok"].includes(x.status),
        reserve:
          x.op === "bill" &&
          ["credit", "reserve"].includes(d.type) &&
          x.remaining > 0,
      }[f.tab])
  );
}
function valueCash(x) {
  return x.op === "close"
    ? x.details.difference
    : x.op === "bill"
      ? x.remaining || x.details.amount
      : x.cash + x.pix;
}
function paintCash() {
  const rows = book.rows.filter(matchCash),
    reserve = balance("reserve") + balance("credit"),
    sum = book.cash + book.pix;
  const tile = (n, v, tab) =>
    fin(
      "<small>" + n + "</small><b>" + price(v) + "</b>",
      "tab",
      tab,
      criteria.tab === tab ? "on" : "",
    );
  const add = !book.locked && permits("post");
  let scroll = $("#cashRows")?.scrollTop || 0;
  $("#ledger").innerHTML =
    '<div class="totals">' +
    tile("Saldo", sum, "") +
    tile("Reservado", reserve, "reserve") +
    tile("Dinheiro", book.cash, "cash") +
    tile("Pix lançado", book.pix, "pix") +
    tile("A receber", balance("in"), "in") +
    tile("A pagar", balance("out"), "out") +
    '</div><div class="line"><small>Disponível · ' +
    price(sum - reserve) +
    "</small><small>" +
    (book.locked
      ? "Fechado"
      : book.rows.filter(
          (x) =>
            x.pix && ["proof", "waiting", "dispute", "ok"].includes(x.status),
        ).length + " Pix a conferir") +
    '</small></div><div class="tools">' +
    (add ? fin("+ Lançar", "new", "", "primary") + fin("Baixar", "pay") : "") +
    fin(icon("sliders-horizontal") + " Filtros", "filter") +
    fin("Mais", "more") +
    "</div>" +
    (Object.values(criteria).some(Boolean)
      ? fin("Limpar filtros · " + rows.length, "clear")
      : "") +
    '<div id="cashRows" class="list"></div>';
  $("#cashRows").innerHTML =
    pageOf($("#cashRows"), rows, "cash", [teamId, criteria], paintCash)
      .map((x) => {
        const d = x.details,
          overdue = billOpen(x) && d.due && d.due < day(Date.now());
        const sub = [
          dateBR(day(x.at_time)),
          personCash(x),
          x.op === "bill" ? kindsCash[d.type] : d.note ? eventsCash[x.op] : "",
          statesCash[x.status] ||
            (x.op === "bill" && x.remaining === 0 ? "Quitado" : ""),
          overdue ? "Vencido" : "",
        ]
          .filter(Boolean)
          .join(" · ");
        return fin(
          '<span class="grow">' +
            esc(titleCash(x)) +
            "<small>" +
            esc(sub) +
            '</small></span><b class="' +
            (overdue || valueCash(x) < 0 || x.status === "dispute"
              ? "loss"
              : "") +
            '">' +
            (valueCash(x) || x.op === "close"
              ? price(valueCash(x))
              : icon("chevron-right")) +
            "</b>",
          "detail",
          x.id,
          "row",
        );
      })
      .join("") || '<p class="empty">Nenhum lançamento.</p>';
  $("#cashRows").scrollTop = scroll;
  icons();
}
const proofField = () =>
  permits("attach")
    ? input(
        "Comprovante",
        "",
        "",
        'type="file" id="receipt" accept="image/jpeg,image/png,image/webp"',
      )
    : "";
async function receiptData() {
  const file = $("#receipt")?.files[0];
  if (!file) return;
  const img = await createImageBitmap(file),
    c = document.createElement("canvas"),
    ratio = Math.min(1, 1600 / Math.max(img.width, img.height));
  c.width = Math.round(img.width * ratio);
  c.height = Math.round(img.height * ratio);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  img.close();
  const data = c.toDataURL("image/jpeg", 0.8);
  if (data.length > 1700000) throw Error("Escolha uma imagem menor.");
  return data;
}
function postForm(title, html, op, collect, button = "Salvar") {
  const rev = book.rev,
    request = crypto.randomUUID(),
    scope = teamId;
  modal(title, html, button, async (f) => {
    const payload = collect(f);
    const image = await receiptData();
    if (teamId !== scope) throw Error("Confira o ministério.");
    await cashRpc(op, { ...payload, image, rev, request });
    panel.close();
    if (route === "collect") await syncDues();
    else await refreshCash();
    if (scope === teamId) toast("Registro salvo.");
  });
}
function newEntry(type = "in", old = {}) {
  const choices = Object.entries(kindsCash)
    .filter(([k]) => k !== "credit" || permits("credit"))
    .map(([id, name]) => ({ id, name }));
  const moving = ["initial", "bank", "withdraw", "deposit"].includes(type);
  postForm(
    "Novo lançamento",
    select("Tipo", "type", choices, type, "Selecione", true) +
      input("Descrição", "note", old.note, 'required maxlength="240"') +
      money("Valor (R$)", "amount", old.amount, true) +
      (moving
        ? ""
        : select("Pessoa", "person", peopleCash(), old.person, "Sem cadastro") +
          "<details " +
          (old.supplier ? "open" : "") +
          "><summary>Responsável ou fornecedor</summary>" +
          input("Nome", "supplier", old.supplier) +
          "</details>" +
          select(
            "Categoria",
            "category",
            categories(),
            old.category,
            "Outros",
          )) +
      (type === "credit"
        ? select(
            "Forma",
            "method",
            opts({ cash: "Dinheiro", pix: "Pix" }),
            "cash",
            "Selecione",
            true,
          )
        : "") +
      "<details><summary>Datas, referência e anexo</summary>" +
      input(
        "Origem",
        "origin",
        old.origin || day(Date.now()),
        'type="date" required',
      ) +
      input("Vencimento", "due", old.due, 'type="date"') +
      input("Referência", "reference", old.reference) +
      proofField() +
      "</details>",
    moving ? "move" : "bill",
    (f) => ({ ...Object.fromEntries(f), amount: cents(f.get("amount")) }),
  );
  $("[name=type]").onchange = (e) => {
    const data = Object.fromEntries(new FormData($("#panel form")));
    try {
      data.amount = cents(data.amount) || "";
    } catch {
      data.amount = "";
    }
    newEntry(e.target.value, data);
  };
}
function payment(id, selected = null) {
  const initial = getEntry(id),
    type =
      initial?.details.type ||
      (book.rows.some((x) => billOpen(x) && x.details.type === "in")
        ? "in"
        : "out");
  const bills = book.rows.filter(
    (x) =>
      (!selected || selected.includes(x.id)) &&
      billOpen(x) &&
      x.remaining > x.held &&
      (x.details.type !== "credit" || permits("credit")),
  );
  if (!bills.length) return toast("Nenhuma conta disponível para baixa.");
  if (id) bills.sort((a, b) => Number(b.id === id) - Number(a.id === id));
  const options = bucket(bills, (x) => x.details.category || "Outros")
    .map(
      ([kind, items]) =>
        '<details class="allocation55" ' +
        (selected || items.some((x) => x.id === id) || bills.length <= 4
          ? "open"
          : "") +
        "><summary>" +
        esc(kind) +
        " · " +
        items.length +
        "</summary>" +
        items
          .map(
            (x) =>
              '<div data-kind="' +
              x.details.type +
              '" class="allocation">' +
              money(
                esc(
                  [titleCash(x), personCash(x), price(x.remaining - x.held)]
                    .filter(Boolean)
                    .join(" · "),
                ),
                x.id,
                selected || x.id === id ? x.remaining - x.held : "",
              ) +
              "</div>",
          )
          .join("") +
        "</details>",
    )
    .join("");
  postForm(
    "Baixar contas",
    select(
      "Movimento",
      "direction",
      opts({ in: "Receber", out: "Pagar" }),
      type,
      "Selecione",
      true,
    ) +
      select(
        "Quem pagou ou recebeu",
        "person",
        peopleCash(),
        initial?.details.person,
        "Sem cadastro",
      ) +
      (bills.length > 4 ? input("Procurar conta", "search") : "") +
      '<div class="billsList">' +
      options +
      '</div><div class="pair payments55">' +
      money(
        "Dinheiro",
        "cash",
        selected
          ? bills.reduce((s, x) => s + x.remaining - x.held, 0)
          : initial
            ? initial.remaining - initial.held
            : "",
      ) +
      money("Pix", "pix") +
      "</div>" +
      '<details id="extraPay"><summary>Troco, comprovante e observação</summary>' +
      money("Entregue em dinheiro", "given") +
      proofField() +
      input("Observação", "note") +
      "</details>",
    "pay",
    (f) => {
      const lines = amounts();
      if (!lines.length) throw Error("Informe o valor em cada conta.");
      return {
        type: f.get("direction"),
        person: f.get("person"),
        lines,
        cash: cents(f.get("cash")),
        pix: cents(f.get("pix")),
        given: cents(f.get("given") || f.get("cash")),
        note: f.get("note"),
      };
    },
    "Confirmar baixa",
  );
  const form = $("#panel form");
  const foot = form.querySelector("footer");
  foot.prepend(form.querySelector(".payments55"));
  foot.insertAdjacentHTML(
    "afterbegin",
    '<div class="line"><b id="sum"></b><small id="change"></small></div>',
  );
  function amounts() {
    return bills
      .filter((x) => !form.elements[x.id].closest(".allocation").hidden)
      .map((x) => ({ id: x.id, amount: cents(form.elements[x.id].value) }))
      .filter((l) => l.amount);
  }
  form.oninput = () => {
    const type = form.elements.direction.value;
    for (const el of form.querySelectorAll(".allocation"))
      el.hidden =
        el.dataset.kind !== type &&
        !(type === "in" && el.dataset.kind === "credit");
    const query = form.elements.search?.value || "";
    const box = form.querySelector(".billsList"),
      nodes = [...box.querySelectorAll(".allocation")];
    const hits = nodes.filter(
      (el) =>
        !el.hidden &&
        (el.querySelector("input").value ||
          Number.isFinite(personRank(el.textContent, query))),
    );
    const shown = new Set(
      pageOf(box, hits, "payment", [type, query], () => form.oninput()),
    );
    for (const el of nodes) el.style.display = shown.has(el) ? "" : "none";
    for (const group of box.querySelectorAll(".allocation55")) {
      group.hidden = ![...group.querySelectorAll(".allocation")].some((el) =>
        shown.has(el),
      );
      if (query || hits.length > 10) group.open = true;
    }
    try {
      const total = amounts().reduce(
        (s, l) =>
          s + l.amount * (getEntry(l.id).details.type === "credit" ? -1 : 1),
        0,
      );
      $("#sum").textContent = "Total · " + price(total);
      const c = cents(form.elements.cash.value),
        p = cents(form.elements.pix.value);
      $("#change").textContent =
        "Falta distribuir " +
        price(total - c - p) +
        " · Troco " +
        price(cents(form.elements.given.value || form.elements.cash.value) - c);
    } catch {
      $("#change").textContent = "Confira os valores.";
    }
  };
  pageStates.delete("payment");
  form.oninput();
}
function detailsCash(x) {
  const d = x.details,
    active = !book.locked && x.status !== "reverse",
    file = x.details.file
      ? x
      : book.rows.find((y) => y.details.target === x.id && y.details.file);
  const data = [
    ["Movimento", eventsCash[x.op] || kindsCash[d.type]],
    [
      "Data",
      new Date(x.at_time).toLocaleString("pt-BR", {
        timeZone: "America/Fortaleza",
      }),
    ],
    ["Operador", admin ? label(x.actor) : ""],
    ["Pessoa", personCash(x)],
    ["Fornecedor", d.person ? d.supplier : ""],
    ["Categoria", d.category],
    ["Origem", dateBR(d.origin)],
    ["Vencimento", dateBR(d.due)],
    ["Referência", d.reference],
    ["Valor", d.amount && price(d.amount)],
    ["Restante", billOpen(x) && price(x.remaining)],
    ["Pix informado", x.held && price(x.held)],
    ["Dinheiro", x.cash && price(x.cash)],
    ["Pix", x.pix && price(x.pix)],
    ["Troco", d.change && price(d.change)],
    ["Situação", statesCash[x.status]],
    ["Esperado", d.expected != null && price(d.expected)],
    ["Contado", d.counted != null && price(d.counted)],
    ["Diferença", d.difference != null && price(d.difference)],
    ["Pix lançado", d.digital != null && price(d.digital)],
  ];
  let html = data
    .filter(([, v]) => v)
    .map(
      ([k, v]) =>
        '<div class="line"><small>' + k + "</small><b>" + esc(v) + "</b></div>",
    )
    .join("");
  for (const y of book.rows) {
    const line =
      (d.lines || []).find((l) => l.id === y.id) ||
      (y.details.lines || []).find((l) => l.id === x.id);
    if (line || y.details.target === x.id || d.target === y.id)
      html += fin(
        esc(titleCash(y)) + (line ? " · " + price(line.amount) : "") + " ›",
        "detail",
        y.id,
      );
  }
  if (d.person) html += fin("Ficha financeira", "person", d.person);
  if (file && permits("attach"))
    html += fin("Abrir comprovante", "receipt", file.id);
  if (active) {
    if (
      billOpen(x) &&
      x.remaining > x.held &&
      d.type !== "credit" &&
      permits("post")
    )
      html += fin("Baixar", "pay", x.id, "primary");
    if (x.pix && x.status === "waiting" && permits("attach"))
      html += fin("Anexar comprovante", "proof", x.id);
    if (x.pix && permits("verify")) {
      if (x.status !== "verify")
        html += fin("Confirmar crédito ou débito", "verify", x.id);
      if (!["waiting", "dispute"].includes(x.status))
        html += fin("Marcar divergência", "dispute", x.id);
    }
    if (permits("reverse") && ["pay", "move", "bill"].includes(x.op))
      html += fin("Estornar", "reverse", x.id, "loss");
  }
  if (
    x.status === "reverse" &&
    x.op === "bill" &&
    permits("post") &&
    !book.locked
  )
    html += fin("Refazer lançamento", "redo", x.id);
  modal(titleCash(x), html);
}
function cashExport() {
  const csv = [
    [
      "Data",
      "Tipo",
      "Descrição",
      "Pessoa",
      "Categoria",
      "Referência",
      "Dinheiro",
      "Pix",
      "Estado",
      "Pendente",
      "Diferença",
    ],
    ...book.rows
      .filter(matchCash)
      .map((x) => [
        day(x.at_time),
        eventsCash[x.op] || kindsCash[x.details.type],
        titleCash(x),
        personCash(x),
        x.details.category,
        x.details.reference,
        x.status === "reverse" ? 0 : x.cash / 100,
        ["reverse", "waiting"].includes(x.status) ? 0 : x.pix / 100,
        statesCash[x.status],
        billOpen(x) ? x.remaining / 100 : "",
        x.op === "close" ? x.details.difference / 100 : "",
      ]),
  ]
    .map((row) =>
      row
        .map(
          (v) =>
            '"' +
            (typeof v === "number"
              ? v.toFixed(2).replace(".", ",")
              : String(v ?? "")
                  .replace(/^\s*[=+@-]/, "'$&")
                  .replaceAll('"', '""')) +
            '"',
        )
        .join(";"),
    )
    .join("\r\n");
  const a = document.createElement("a");
  a.download = "Caixa-" + day(Date.now()) + ".csv";
  a.href = URL.createObjectURL(
    new Blob(["\uFEFF" + csv], { type: "text/csv" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function financeAction(act, id) {
  if (!book) return;
  if (act === "new") return newEntry();
  if (act === "redo")
    return newEntry(getEntry(id).details.type, getEntry(id).details);
  if (act === "detail") return detailsCash(getEntry(id));
  if (act === "pay") return payment(id);
  if (act === "export") return cashExport();
  if (act === "report") return reportD(id, null, "cash");
  if (act === "campaigns") {
    panel.close();
    clearCollections();
    scopeD = teamId;
    tabD = "orders";
    route = "collect";
    draw();
    return;
  }
  if (route === "collect" && act === "person") return profileD(id);
  if (act === "receipt") {
    const image = await cashRpc("receipt", { target: id });
    if (image && panel.open)
      modal(
        "Comprovante",
        '<img alt="Comprovante" style="width:100%" src="' + esc(image) + '">',
      );
    return;
  }
  if (act === "more")
    return modal(
      "Caixa · " + label(teamId),
      fin("Contas abertas", "tab", "open") +
        fin("Conferir Pix", "tab", "review") +
        fin("Fechamentos", "tab", "close") +
        launchBtn("Prestação de contas", "statement") +
        fin("Baixar extrato CSV", "export") +
        fin("Extrato Excel", "report", "xlsx") +
        fin("Extrato PDF", "report", "pdf") +
        (permits("collect")
          ? fin("Fardamentos e campanhas", "campaigns")
          : "") +
        (!book.locked && permits("post")
          ? fin("Nova categoria", "category")
          : "") +
        (permits("close")
          ? book.locked
            ? fin("Iniciar novo período", "next")
            : fin("Fechar caixa", "close")
          : "") +
        (book.locked && permits("reopen")
          ? fin("Reabrir caixa", "reopen")
          : ""),
    );
  if (act === "filter")
    return modal(
      "Filtros",
      input("Buscar", "q", criteria.q) +
        select("Pessoa", "person", peopleCash(), criteria.person, "Todas") +
        select(
          "Categoria",
          "category",
          categories(),
          criteria.category,
          "Todas",
        ) +
        select(
          "Movimentos",
          "tab",
          opts({
            open: "Contas abertas",
            in: "A receber",
            out: "A pagar",
            pix: "Pix",
            cash: "Dinheiro",
            close: "Fechamentos",
            review: "Pix a conferir",
            reserve: "Verbas e créditos",
          }),
          criteria.tab,
          "Todos",
        ) +
        '<div class="pair">' +
        input("De", "from", criteria.from, 'type="date"') +
        input("Até", "to", criteria.to, 'type="date"') +
        "</div>",
      "Aplicar",
      (f) => {
        criteria = Object.fromEntries(f);
        panel.close();
        paintCash();
      },
    );
  if (["tab", "clear", "person"].includes(act)) {
    criteria =
      act === "clear"
        ? {}
        : act === "person"
          ? { person: id }
          : { ...criteria, tab: id };
    panel.close();
    paintCash();
    return;
  }
  if (act === "close") {
    postForm(
      "Fechar caixa",
      "<b>Dinheiro esperado · " +
        price(book.cash) +
        "</b><small>Pix lançado · " +
        price(book.pix) +
        "</small>" +
        money("Dinheiro contado", "counted", "", true) +
        '<b id="difference"></b>' +
        input("Observação", "note"),
      "close",
      (f) => ({ counted: cents(f.get("counted")), note: f.get("note") }),
      "Fechar caixa",
    );
    $("[name=counted]").oninput = (e) => {
      try {
        $("#difference").textContent =
          "Diferença · " + price(cents(e.target.value) - book.cash);
      } catch {
        $("#difference").textContent = "Confira o valor.";
      }
    };
    return;
  }
  const title = {
    proof: "Anexar comprovante",
    verify: "Conferir Pix",
    dispute: "Marcar divergência",
    reverse: "Estornar",
    next: "Iniciar novo período",
    reopen: "Reabrir caixa",
    category: "Nova categoria",
  }[act];
  if (title)
    postForm(
      title,
      (id
        ? "<b>" +
          esc(titleCash(getEntry(id))) +
          " · " +
          price(valueCash(getEntry(id))) +
          "</b>"
        : "") +
        (act === "proof"
          ? proofField()
          : input(
              act === "category"
                ? "Nome"
                : act === "verify" || act === "next"
                  ? "Observação"
                  : "Motivo",
              "note",
              "",
              ["verify", "next"].includes(act) ? "" : "required",
            )),
      act,
      (f) => ({ target: id || null, note: f.get("note") }),
      "Confirmar",
    );
}
