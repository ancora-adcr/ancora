"use strict";
let savedD = {};
const dateOfD = (x) =>
  x.details.origin ||
  (!x.details.historical && x.at_time ? day(x.at_time) : "");
const byNameD = (a, b) => pickerCollator.compare(a.name, b.name);
function paymentsD() {
  const dates = new Map();
  for (const x of ds.cash.rows) {
    if (
      x.op !== "pay" ||
      ["reverse", "proof", "waiting", "dispute"].includes(x.status)
    )
      continue;
    const d = dateOfD(x);
    if (d)
      for (const l of x.details.lines || [])
        if (d > (dates.get(l.id) || "")) dates.set(l.id, d);
  }
  return dates;
}
function sortD(data) {
  const f = filterD,
    dates = paymentsD(),
    today = todayD();
  const records = data
    .map((p) => {
      const rows = p.rows,
        open = rows.filter((x) => x.remaining > (x.held || 0)),
        late = open.filter(overdueD);
      const amount = dueSum(rows),
        review = rows.some(pendingPix),
        paid = !!rows.length && !amount && !review;
      const lastPaid = rows.reduce(
        (d, x) => (dates.get(x.id) > d ? dates.get(x.id) : d),
        "",
      );
      return {
        ...p,
        amount,
        review,
        paid,
        lastPaid,
        settled: paid && rows.every((x) => dates.has(x.id)) ? lastPaid : "",
        openCount: open.length,
        earliest: late.map((x) => x.details.due).sort()[0],
        late: sumD(late, (x) => x.remaining - (x.held || 0)),
        partial:
          !!open.length &&
          rows.some(
            (x) =>
              (tabD === "orders" || x.remaining > 0) &&
              x.remaining < x.details.amount &&
              !pendingPix(x),
          ),
        former: isFormer(find(p.member || p.id), scopeD),
        future: open.some((x) => x.details.due > today),
        today: open.some((x) => x.details.due === today),
      };
    })
    .filter((p) => {
      const last = p.last?.info;
      if (f.former && !p.former) return false;
      if (!f.status) return true;
      return {
        open: p.openCount,
        late: p.late,
        paid: p.paid,
        current: !p.late && !p.review && p.rows.length,
        future: p.future,
        today: p.today,
        partial: p.partial,
        review: p.review,
        exempt: p.exempt,
        former: p.former,
        fresh: !last && p.openCount,
        follow: last?.follow === today,
        promise: p.openCount && last?.promise && last.promise < today,
      }[f.status];
    });
  const group = (p) =>
    p.late ? 0 : p.openCount ? 1 : p.review ? 2 : p.paid ? 3 : 4;
  const recent = (a, b) => b.lastPaid.localeCompare(a.lastPaid);
  const overdue = (a, b) =>
    (a.earliest || "9999").localeCompare(b.earliest || "9999");
  return records.sort((a, b) => {
    const order = {
      name: () => byNameD(a, b),
      desc: () => byNameD(b, a),
      value: () => b.amount - a.amount,
      small: () => a.amount - b.amount,
      count: () => b.openCount - a.openCount,
      late: () => overdue(a, b),
      payment: () => recent(a, b),
      contact: () => (a.last?.at || "").localeCompare(b.last?.at || ""),
    };
    return (
      order[f.sort]?.() ||
      group(a) - group(b) ||
      b.amount - a.amount ||
      overdue(a, b) ||
      (a.paid && b.paid ? b.settled.localeCompare(a.settled) : 0) ||
      byNameD(a, b)
    );
  });
}
function filterDialogD() {
  const monthly = tabD === "months",
    list = tabD === "list";
  const statuses = {
    open: "Com pendências",
    late: "Em atraso",
    today: "Vence hoje",
    future: "A vencer",
    partial: "Pagamento parcial",
    current: "Em dia",
    paid: "Quitados",
    review: "Conferir Pix",
    ...(monthly ? { exempt: "Isentos" } : {}),
    ...(list
      ? {
          fresh: "Sem contato",
          follow: "Retorno hoje",
          promise: "Promessa vencida",
        }
      : {}),
  };
  const order = {
    value: "Maior dívida",
    small: "Menor dívida",
    late: "Maior atraso",
    count: monthly ? "Mais meses pendentes" : "Mais pendências",
    payment: "Último pagamento",
    name: "A a Z",
    desc: "Z a A",
    ...(list ? { contact: "Contato mais antigo" } : {}),
  };
  const extra = monthly
    ? select(
        "Mês",
        "month",
        monthsD.map((name, i) => ({ id: String(i + 1), name })),
        filterD.month,
        "Ano inteiro",
      )
    : list
      ? select(
          "Origem",
          "category",
          [...new Set(groupsD().flatMap((p) => p.rows.map(dueKind)))]
            .sort()
            .map((name) => ({ name, id: name })),
          filterD.category,
          "Todas",
        )
      : select("Entrega", "delivery", opts(stagesD), filterD.delivery, "Todas");
  modal(
    "Filtros",
    select("Situação", "status", opts(statuses), filterD.status, "Todas") +
      extra +
      select(
        "Ordem",
        "sort",
        opts(order),
        filterD.sort,
        "Prioridade de cobrança",
      ) +
      check("Só ex-participantes", "former", "yes", !!filterD.former) +
      dueBtn("Limpar filtros", "resetFilters"),
    "Aplicar",
    (f) => {
      filterD = { q: filterD.q, ...Object.fromEntries(f) };
      panel.close();
      renderD();
    },
  );
}
const monthColumnsD = () =>
  monthsD
    .map((_, i) => i)
    .filter((i) => !filterD.month || i + 1 === Number(filterD.month));
function monthlyResultsD() {
  const members = new Map();
  for (const r of annualSlots()) {
    if (
      !r.slot.startsWith(yearD + "-") ||
      (filterD.month && Number(r.slot.slice(-2)) !== Number(filterD.month))
    )
      continue;
    if (!members.has(r.member))
      members.set(r.member, {
        id: r.member,
        name: label(r.member),
        rows: [],
        waived: 0,
      });
    const p = members.get(r.member);
    if (r.status === "exempt") p.waived++;
    else p.rows.push(ds.index.get(r.bill));
  }
  return sortD(
    [...members.values()]
      .filter((p) =>
        [
          p.name,
          personInfo(find(p.id)),
          ...p.rows.map((x) => label(x.details.person)),
        ].some((v) => Number.isFinite(personRank(v, filterD.q))),
      )
      .map((p) => ({ ...p, exempt: !p.rows.length && !!p.waived })),
  );
}
function collectionRowsD() {
  const month = tabD === "months",
    orders = tabD === "orders",
    people = month ? annualD() : orders ? ordersD() : selectedD();
  const split = !filterD.status && !filterD.sort && !filterD.q?.trim();
  const closed = split ? people.filter((p) => p.paid) : [],
    visible = split ? people.filter((p) => !p.paid) : people;
  const box = $("#rowsD"),
    sig = [scopeD, month ? yearD : orders ? campaignD : null, filterD];
  const summary =
    people.length +
    (orders ? " pedidos" : month ? " participantes" : " pessoas") +
    " · " +
    price(sumD(people, (p) => p.amount)) +
    " em aberto";
  const late = sumD(people, (p) => p.late);
  $("#totD").textContent = [
    month && filterD.month ? monthsD[filterD.month - 1] : "",
    filterD.category,
    summary,
    late ? price(late) + " vencidos" : "",
    orders
      ? sumD(people, (o) => o.qty) +
        " un. · " +
        sumD(
          people.filter((o) => ["ready", "ordered"].includes(o.delivery)),
          (o) => o.qty,
        ) +
        " a entregar"
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const item = (p) => {
    const due = p.late
      ? (p.late === p.amount
          ? "Vencido desde "
          : price(p.late) + " vencidos desde ") + dateBR(p.earliest)
      : p.today
        ? "Vence hoje"
        : p.future
          ? "A vencer"
          : p.openCount
            ? "Em aberto"
            : "";
    const status = p.paid
      ? "Quitado" + (p.settled ? " em " + dateBR(p.settled) : "")
      : p.exempt
        ? "Isento"
        : p.review
          ? "Conferir Pix"
          : p.partial
            ? "Parcial"
            : !p.rows.length
              ? "Sem cobrança"
              : "";
    const info = [
      due,
      status,
      filterD.sort === "payment" && !p.paid && p.lastPaid
        ? "Último pagamento " + dateBR(p.lastPaid)
        : "",
      p.former ? "Ex-participante" : "",
      month && p.openCount
        ? p.openCount +
          (p.openCount === 1 ? " mês pendente" : " meses pendentes")
        : "",
      orders
        ? p.qty +
          " × " +
          (p.size || "Sem tamanho") +
          " · " +
          stagesD[p.delivery]
        : "",
      p.last?.info.promise && p.amount
        ? "Promessa " + dateBR(p.last.info.promise)
        : "",
      p.last
        ? p.last.info.historical
          ? "Contato anterior"
          : "Contato " + dateBR(day(p.last.at))
        : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const amount =
      p.paid || p.exempt ? "" : p.review && !p.amount ? "Pix" : price(p.amount);
    return dueBtn(
      '<span class="grow">' +
        esc(p.name) +
        (tabD === "list" ? debtLine(p) : "") +
        "<small>" +
        esc(info) +
        '</small></span><b class="' +
        (p.late ? "loss" : p.review ? "blue55" : p.amount ? "gold55" : "") +
        '">' +
        esc(amount) +
        "</b>",
      month ? "grid" : orders ? "order" : "person",
      p.id,
      "row",
    );
  };
  const wasOpen = box.querySelector("details")?.open;
  box.innerHTML =
    '<div id="pending57"></div>' +
    (closed.length
      ? '<details class="paid57" ' +
        (wasOpen ? "open" : "") +
        "><summary>Quitados (" +
        closed.length +
        ')</summary><div id="settled57"></div></details>'
      : "");
  const pending = $("#pending57");
  pending.innerHTML =
    pageOf(pending, visible, "collect-" + tabD, sig, drawD)
      .map(item)
      .join("") ||
    (!closed.length ? '<p class="empty">Nenhum registro encontrado.</p>' : "");
  if (closed.length) {
    const target = $("#settled57"),
      group = target.parentElement;
    function paint() {
      target.innerHTML = pageOf(target, closed, "settled-" + tabD, sig, paint)
        .map(item)
        .join("");
    }
    group.ontoggle = () => {
      if (group.open) paint();
    };
    if (group.open) paint();
  }
}
function historyD(p, contacts) {
  const ids = new Set(p.rows.map((x) => x.id));
  const rows = contacts.map((c) => ({
    type: "contact",
    date: c.info.historical ? "" : day(c.at),
    text: [
      "Contato",
      c.info.note,
      c.info.follow && "Retorno " + dateBR(c.info.follow),
      c.info.promise && "Promessa " + dateBR(c.info.promise),
      admin && label(c.by),
    ]
      .filter(Boolean)
      .join(" · "),
  }));
  for (const x of p.rows)
    rows.push({
      type: "bill",
      date: dateOfD(x),
      id: x.id,
      text: [
        dueKind(x),
        titleCash(x),
        price(x.details.amount),
        statusD(x),
        x.details.due && "Venc. " + dateBR(x.details.due),
      ]
        .filter(Boolean)
        .join(" · "),
    });
  for (const x of ds.cash.rows) {
    if (x.op !== "pay" || x.status === "reverse") continue;
    const lines = x.details.lines.filter((l) => ids.has(l.id));
    if (!lines.length) continue;
    const kinds = [...new Set(lines.map((l) => dueKind(ds.index.get(l.id))))];
    rows.push({
      type: "pay",
      id: x.id,
      date: dateOfD(x),
      text: [
        ["proof", "dispute", "waiting"].includes(x.status)
          ? "Conferir Pix"
          : "Pagamento",
        kinds.join(", "),
        price(sumD(lines, (l) => l.amount)),
      ].join(" · "),
    });
  }
  const body = $("#billD"),
    footer = panel.querySelector("footer"),
    summary = panel.querySelector(".summary55"),
    stack = body.parentElement,
    top = stack.scrollTop;
  const area = document.createElement("section");
  area.id = "history57";
  area.innerHTML =
    '<div class="line"><b>Histórico</b><button type="button">Voltar à ficha</button></div>' +
    input("", "histQ", "", "type=search placeholder=Buscar aria-label=Buscar") +
    '<div class="pair">' +
    select(
      "Tipo",
      "histType",
      opts({ bill: "Cobranças", pay: "Pagamentos", contact: "Contatos" }),
      "",
      "Todos",
    ) +
    select(
      "Ordem",
      "histOrder",
      opts({ asc: "Mais antigos" }),
      "",
      "Mais recentes",
    ) +
    '</div><div class="pair">' +
    input("De", "histFrom", "", "type=date") +
    input("Até", "histTo", "", "type=date") +
    '</div><div id="historyRows"></div>';
  body.hidden = footer.hidden = summary.hidden = true;
  stack.append(area);
  stack.scrollTop = 0;
  area.querySelector("button").onclick = () => {
    area.remove();
    body.hidden = footer.hidden = summary.hidden = false;
    stack.scrollTop = top;
    $("#more55").focus({ preventScroll: true });
  };
  const box = $("#historyRows");
  pageStates.delete("history");
  function render() {
    const value = (n) => area.querySelector("[name=hist" + n + "]").value;
    const q = value("Q"),
      type = value("Type"),
      from = value("From"),
      to = value("To"),
      order = value("Order");
    const matches = rows
      .filter(
        (x) =>
          (!type || x.type === type) &&
          (!from || x.date >= from) &&
          (!to || (x.date && x.date <= to)) &&
          Number.isFinite(personRank(x.text + " " + dateBR(x.date), q)),
      )
      .sort(
        (a, b) =>
          Number(!a.date) - Number(!b.date) ||
          (order ? 1 : -1) * a.date.localeCompare(b.date),
      );
    box.innerHTML =
      pageOf(box, matches, "history", [q, type, from, to, order], render)
        .map((x) => {
          const title =
            '<span class="grow">' +
            esc(x.text) +
            "<small>" +
            esc(x.date ? dateBR(x.date) : "Sem data informada") +
            "</small></span>";
          return x.id
            ? dueBtn(title, "source", x.id, "row")
            : '<div class="row">' + title + "</div>";
        })
        .join("") || '<p class="empty">Nenhum registro encontrado.</p>';
  }
  area.oninput = render;
  area.onchange = render;
  render();
}
