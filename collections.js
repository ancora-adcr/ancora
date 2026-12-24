"use strict";
let scopeD,
  ds,
  tabD = "list",
  filterD = {},
  revD = 0,
  yearD = new Date().getFullYear(),
  campaignD;
const monthsD = "Jan Fev Mar Abr Mai Jun Jul Ago Set Out Nov Dez".split(" ");
const dueBtn = (s, act, id = "", c = "") => btn(s, "due-" + act, id, c);
const hasD = (r, t = scopeD) => admin || model.rights?.[t]?.includes(r);
const membersD = () => list("person").filter((p) => associated(p, scopeD));
const todayD = () => day(Date.now());
const sumD = (rows, f) => rows.reduce((v, x) => v + (f(x) || 0), 0);
const stagesD = {
  unknown: "Não informada",
  ordered: "Encomendado",
  ready: "A retirar",
  delivered: "Entregue",
};
const partsD = (i) =>
  ds.months
    .filter((x) => x.slot.startsWith(i + "/"))
    .map((x) => ds.index.get(x.bill))
    .filter(Boolean);
function clearCollections() {
  revD++;
  yearD = Number(todayD().slice(0, 4));
  scopeD = ds = campaignD = null;
  filterD = {};
  tabD = "list";
}
async function homeStats() {
  const dest = $("#stats");
  if (!dest) return;
  const teams = list("team").filter(
    (m) =>
      hasD("collect", m.id) ||
      hasD("kitchen", m.id) ||
      hasD("counter", m.id) ||
      hasD("finance", m.id),
  );
  for (const team of teams) {
    if (!dest.isConnected) return;
    const t = team.id;
    if (hasD("finance", t)) {
      const { data } = await db.rpc("caixa", { t, op: "read", body: {} });
      if (data && dest.isConnected) {
        const bills = data.rows.filter(
          (x) => billOpen(x) && x.details.type === "in",
        );
        const late = bills.filter(
          (x) => x.details.due && x.details.due < todayD(),
        );
        dest.insertAdjacentHTML(
          "beforeend",
          dueBtn(
            esc(team.name) +
              " · " +
              price(sumD(late, (x) => x.remaining - x.held)) +
              " vencidos · " +
              price(sumD(bills, (x) => x.remaining)) +
              " em aberto",
            hasD("collect", t) ? "home" : "cash",
            t,
            "row",
          ),
        );
      }
    }
    if (hasD("kitchen", t) || hasD("counter", t)) {
      const { data } = await db.rpc("cantina", { t, op: "read", body: {} });
      if (data?.current?.id && !data.current.closed && dest.isConnected)
        dest.insertAdjacentHTML(
          "beforeend",
          dueBtn(
            esc(team.name) +
              " · " +
              data.orders.filter((o) => o.stage !== "cancelled" && !complete(o))
                .length +
              " pedidos pendentes",
            "kitchen",
            t,
            "row",
          ),
        );
    }
  }
}
function startCollections() {
  const teams = list("team").filter(
    (m) => hasD("collect", m.id) && hasD("finance", m.id),
  );
  if (!teams.length) {
    $("#collect").innerHTML = admin
      ? btn("Cadastrar ministério", "go", "team")
      : "Sem ministério disponível";
    return;
  }
  if (!teams.some((m) => m.id === scopeD)) {
    clearCollections();
    scopeD = teams[0].id;
  }
  $("#collect").innerHTML =
    '<div class="line"><h2>Cobranças</h2>' +
    select("", "ministryD", teams, scopeD) +
    '</div><small id="msgD">Atualizando…</small><div id="viewD"></div>';
  const s = $("[name=ministryD]");
  s.options[0].remove();
  s.setAttribute("aria-label", "Ministério");
  s.onchange = () => {
    clearCollections();
    scopeD = s.value;
    startCollections();
  };
  if (ds) renderD();
  syncDues();
}
async function callD(op, body) {
  const { data, error } = await db.rpc("cobrancas", { t: scopeD, op, body });
  if (error) {
    if (
      /Sem acesso|Sem permissão neste caixa|Acesso não autorizado/.test(
        error.message,
      )
    ) {
      clearCollections();
      panel.close();
      route = "home";
      draw();
      await load();
    }
    throw Error(
      error.code === "P0001"
        ? error.message
        : "Confira a conexão e tente novamente.",
    );
  }
  return data;
}
async function syncDues() {
  if (route !== "collect" || panel.open || !$("#msgD")) return;
  const token = ++revD;
  try {
    const next = await callD("read", { rev: ds?.rev, cashRev: ds?.cash.rev });
    if (token !== revD || !$("#msgD") || panel.open) return;
    $("#msgD").textContent = "";
    if (!next.same) {
      ds = next;
      ds.index = new Map(ds.cash.rows.map((x) => [x.id, x]));
      ds.link = new Map(ds.months.map((x) => [x.bill, x]));
      ds.proof = new Set(
        ds.cash.rows
          .filter(
            (x) =>
              x.op === "pay" &&
              x.pix &&
              ["proof", "waiting", "dispute"].includes(x.status),
          )
          .flatMap((x) => x.details.lines.map((l) => l.id)),
      );
      renderD();
    }
  } catch (e) {
    if ($("#msgD")) $("#msgD").textContent = e.message;
  }
}
setInterval(() => {
  if (!document.hidden && !busy && route === "collect") syncDues();
}, 12000);
const overdueD = (x) =>
  x.details.due && x.details.due < todayD() && x.remaining > x.held;
const statusD = (x) =>
  !x || x.status === "reverse"
    ? "Estornado"
    : x.held
      ? "Pix informado"
      : x.remaining === 0
        ? ds.proof.has(x.id)
          ? "Em conferência"
          : "Pago"
        : x.remaining < x.details.amount
          ? "Parcial"
          : overdueD(x)
            ? "Vencido"
            : x.details.due
              ? "A vencer"
              : "Aberto";
function groupsD() {
  const people = new Map(
    membersD().map((m) => [m.id, { id: m.id, name: label(m.id), rows: [] }]),
  );
  for (const x of ds.cash.rows) {
    if (x.op !== "bill" || x.details.type !== "in" || x.status === "reverse")
      continue;
    const id = x.details.person || x.id;
    if (!people.has(id))
      people.set(id, {
        id,
        name: x.details.person ? label(id) : x.details.supplier || titleCash(x),
        rows: [],
      });
    people.get(id).rows.push(x);
  }
  return [...people.values()]
    .filter((p) => p.rows.length)
    .map((p) => {
      const last = ds.contacts.find((c) => c.info.member === p.id),
        late = p.rows.filter(overdueD),
        earliest = late.map((x) => x.details.due).sort()[0];
      return {
        ...p,
        last,
        earliest,
        review: p.rows.some((x) => ds.proof.has(x.id)),
        amount: sumD(p.rows, (x) => x.remaining),
        late: sumD(late, (x) => x.remaining - x.held),
        months: p.rows.filter(
          (x) => x.remaining && ds.link.get(x.id)?.slot.length === 7,
        ).length,
      };
    });
}
function selectedD() {
  const f = filterD;
  return groupsD()
    .filter((p) => {
      const q = f.q,
        match = [
          p.name,
          find(p.id)?.data.nick,
          ...p.rows.map((x) => label(ds.link.get(x.id)?.member)),
        ].some((v) => Number.isFinite(personRank(v, q)));
      const last = p.last?.info;
      return (
        match &&
        (!f.status ||
          {
            open: p.amount > 0,
            paid: !p.amount && !p.review,
            late: p.late > 0,
            future: p.rows.some((x) => x.remaining && x.details.due > todayD()),
            fresh: !last && p.amount,
            follow: last?.follow === todayD(),
            promise: p.amount && last?.promise && last.promise < todayD(),
            review: p.review,
          }[f.status])
      );
    })
    .sort((a, b) =>
      filterD.sort === "value"
        ? b.amount - a.amount
        : filterD.sort === "contact"
          ? (a.last?.at || "").localeCompare(b.last?.at || "")
          : (a.earliest || "9999").localeCompare(b.earliest || "9999") ||
            b.amount - a.amount,
    );
}
function monthRows(id) {
  return monthsD.map((m, i) => {
    const slot = yearD + "-" + String(i + 1).padStart(2, "0"),
      r = ds.months.find((x) => x.member === id && x.slot === slot),
      x = ds.index.get(r?.bill);
    return {
      m,
      x,
      state:
        !r || r.status === "outside"
          ? "Fora"
          : r.status === "exempt"
            ? "Isento"
            : statusD(x),
    };
  });
}
const annualSlots = () =>
  ds.months.filter(
    (r) =>
      /^\d{4}-\d{2}$/.test(r.slot) &&
      r.status !== "outside" &&
      (r.status === "exempt" ||
        (ds.index.has(r.bill) && ds.index.get(r.bill).status !== "reverse")),
  );
const yearsD = () =>
  [...new Set(annualSlots().map((r) => Number(r.slot.slice(0, 4))))].sort(
    (a, b) => b - a,
  );
const enrolledD = () =>
  new Set(
    annualSlots()
      .filter((r) => r.slot.startsWith(yearD + "-"))
      .map((r) => r.member),
  );
const annualD = () =>
  [...enrolledD()]
    .map((id) => ({ id, name: label(id) }))
    .filter((p) =>
      Number.isFinite(
        personRank(p.name + " " + (find(p.id)?.data.nick || ""), filterD.q),
      ),
    )
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
const eligibleD = () =>
  list("person").filter((p) => p.data.teams?.includes(scopeD));
function annualPrice() {
  const r = annualSlots().find((r) => r.slot.startsWith(yearD + "-") && r.bill);
  return ds.index.get(r?.bill)?.details.amount || "";
}
function newYearD() {
  const choices = eligibleD();
  dForm(
    "Adicionar ano",
    input(
      "Ano",
      "year",
      Math.max(Number(todayD().slice(0, 4)), (yearsD()[0] || 0) + 1),
      'type="number" min="1900" max="2200" required',
    ) +
      money("Mensalidade", "amount", "", true) +
      input(
        "Dia do vencimento",
        "day",
        31,
        'type="number" min="1" max="31" required',
      ) +
      "<fieldset><legend>Janeiro a dezembro</legend>" +
      '<input type="search" id="yearQuery" aria-label="Buscar participante" placeholder="Buscar participante">' +
      check("Todos", "allYears", "yes", false) +
      '<div class="yearChoices">' +
      choices
        .map((p) => check(label(p.id), "annualPerson", p.id, false))
        .join("") +
      '</div><small id="yearEmpty" hidden>Nenhum resultado</small></fieldset><b id="annualTotal"></b>',
    "annual",
    (f) => {
      const year = Number(f.get("year")),
        participants = f.getAll("annualPerson");
      if (yearsD().includes(year)) throw Error("Ano já cadastrado.");
      if (!participants.length) throw Error("Selecione os participantes.");
      return {
        year,
        day: Number(f.get("day")),
        amount: cents(f.get("amount")),
        participants,
      };
    },
  );
  const all = panel.querySelector("[name=allYears]"),
    boxes = [...panel.querySelectorAll("[name=annualPerson]")];
  panel.querySelector("form").addEventListener("input", (e) => {
    const query = $("#yearQuery").value;
    const visible = boxes.filter((b) => {
      const p = find(b.value);
      const show = Number.isFinite(
        personRank(label(b.value) + " " + personInfo(p), query),
      );
      b.closest("label").hidden = !show;
      return show;
    });
    $("#yearEmpty").hidden = !!visible.length;
    all.disabled = !visible.length;
    all.parentElement.lastChild.textContent = query
      ? "Todos os resultados"
      : "Todos";
    if (e.target === all) visible.forEach((b) => (b.checked = all.checked));
    all.checked = !!visible.length && visible.every((b) => b.checked);
    all.indeterminate = !all.checked && visible.some((b) => b.checked);
    const n = boxes.filter((b) => b.checked).length;
    $("#annualTotal").textContent =
      n + " participantes · " + 12 * n + " mensalidades";
  });
}
function activeCampaign() {
  return ds.campaigns.find((x) => x.id === campaignD);
}
function ordersD() {
  return ds.orders.filter(
    (o) =>
      o.campaign === campaignD &&
      Number.isFinite(
        personRank(
          [label(o.member), find(o.member)?.data.nick, o.size].join(" "),
          filterD.q,
        ),
      ) &&
      (!filterD.delivery || o.delivery === filterD.delivery),
  );
}
function renderD() {
  const tab = (n, id) => dueBtn(n, "tab", id, tabD === id ? "on" : "");
  let html =
    '<div class="tools ktabs">' +
    tab("Pessoas", "list") +
    tab("Mensalidades", "months") +
    tab("Campanhas", "orders") +
    "</div>";
  if (tabD === "months") {
    const years = yearsD();
    if (!years.includes(yearD)) yearD = years[0] || null;
    const add = hasD("dues") && hasD("post"),
      enrolled = enrolledD();
    html +=
      '<div class="tools">' +
      (years.length > 1
        ? select(
            "Ano",
            "annualYear",
            years.map((y) => ({ id: String(y), name: String(y) })),
            String(yearD),
          )
        : yearD
          ? "<b>" + yearD + "</b>"
          : "<small>Nenhum ano cadastrado</small>") +
      (add && eligibleD().length ? dueBtn("+ Ano", "annual") : "") +
      (add && yearD && eligibleD().some((p) => !enrolled.has(p.id))
        ? dueBtn("+ Pessoa", "join")
        : "") +
      "</div>";
  }
  if (tabD === "orders") {
    campaignD =
      activeCampaign()?.id ||
      ds.campaigns.find((x) => !x.closed)?.id ||
      ds.campaigns[0]?.id;
    html +=
      '<div class="tools">' +
      (campaignD
        ? select(
            "",
            "planD",
            ds.campaigns.map((c) => ({
              ...c,
              name: c.name + (c.closed ? " · Encerrada" : ""),
            })),
            campaignD,
          )
        : "") +
      (hasD("campaign") ? dueBtn("+ Campanha", "plan") : "") +
      "</div>";
    const c = activeCampaign();
    if (c)
      html +=
        '<div class="line"><span>' +
        esc(c.model || c.name) +
        " · " +
        price(sumD(c.plan, (l) => l.amount)) +
        "</span>" +
        dueBtn("Detalhes", "info") +
        (hasD("campaign")
          ? dueBtn(c.closed ? "Reabrir" : "Encerrar", "closePlan")
          : "") +
        (!c.closed && hasD("campaign") && hasD("post")
          ? dueBtn("+ Pessoa", "enroll", "", "primary")
          : "") +
        "</div>";
  }
  html +=
    '<div class="tools">' +
    input(
      "",
      "searchD",
      filterD.q,
      'placeholder="Buscar" aria-label="Buscar"',
    ) +
    (tabD === "months"
      ? ""
      : dueBtn(
          filterD.status || filterD.delivery ? "Filtros •" : "Filtros",
          "filter",
        )) +
    ((tabD === "months" && !yearD) || (tabD === "orders" && !activeCampaign())
      ? ""
      : dueBtn("Exportar", "export")) +
    '</div><small id="totD"></small><div class="list" id="rowsD"></div>';
  const old = $("#rowsD")?.scrollTop || 0;
  $("#viewD").innerHTML = html;
  $("[name=searchD]").oninput = (e) => {
    filterD.q = e.target.value;
    drawD();
  };
  const yy = $("[name=annualYear]");
  if (yy) {
    yy.options[0].remove();
    yy.onchange = () => {
      yearD = Number(yy.value);
      filterD = {};
      renderD();
    };
  }
  const s = $("[name=planD]");
  if (s) {
    s.options[0].remove();
    s.setAttribute("aria-label", "Campanha");
    s.onchange = () => {
      campaignD = s.value;
      renderD();
    };
  }
  drawD();
  $("#rowsD").scrollTop = old;
}
function drawD() {
  const row = (n, s, v, act, id, warn) =>
    dueBtn(
      '<span class="grow">' +
        esc(n) +
        "<small>" +
        esc(s) +
        '</small></span><b class="' +
        (warn ? "loss" : "") +
        '">' +
        esc(v) +
        "</b>",
      act,
      id,
      "row",
    );
  let html = "";
  if (tabD === "list") {
    const people = selectedD();
    $("#totD").textContent =
      people.length +
      " pessoas · " +
      price(sumD(people, (p) => p.late)) +
      " vencidos";
    html = people
      .map((p) =>
        row(
          p.name,
          [
            p.earliest
              ? price(p.late) + " vencidos desde " + dateBR(p.earliest)
              : p.amount
                ? "Em aberto"
                : "Em dia",
            p.months ? p.months + " mens." : "",
            p.review ? "Conferir Pix" : "",
            p.last
              ? p.last.info.historical
                ? "Contato anterior"
                : "Contato " + dateBR(day(p.last.at))
              : "",
          ]
            .filter(Boolean)
            .join(" · "),
          price(p.amount),
          "person",
          p.id,
          p.late,
        ),
      )
      .join("");
  } else if (tabD === "months") {
    const people = annualD();
    $("#totD").textContent = people.length + " participantes";
    html = people
      .map((p) => {
        const entries = monthRows(p.id)
          .map((m) => m.x)
          .filter((x) => x && x.status !== "reverse");
        return row(
          p.name,
          entries.length +
            " meses · " +
            price(sumD(entries, (x) => x.details.amount)) +
            " previstos",
          price(sumD(entries, (x) => x.remaining)),
          "grid",
          p.id,
          entries.some(overdueD),
        );
      })
      .join("");
  } else {
    const list = ordersD();
    $("#totD").textContent =
      sumD(list, (o) => o.qty) +
      " unidades · " +
      sumD(
        list.filter((o) => ["ready", "ordered"].includes(o.delivery)),
        (o) => o.qty,
      ) +
      " a entregar";
    html = list
      .map((o) =>
        row(
          label(o.member),
          o.qty +
            " × " +
            (o.size || "Sem tamanho") +
            " · " +
            stagesD[o.delivery],
          price(sumD(partsD(o.id), (x) => x.remaining)),
          "order",
          o.id,
        ),
      )
      .join("");
  }
  $("#rowsD").innerHTML =
    html || '<p class="empty">Nenhum registro encontrado.</p>';
}
function dForm(title, html, op, collect) {
  const request = crypto.randomUUID(),
    rev = ds.rev,
    t = scopeD;
  modal(title, html, "Salvar", async (f) => {
    const payload = await collect(f);
    if (t !== scopeD) throw Error("Confira o ministério.");
    await callD(op, { ...payload, request, rev });
    if (op === "annual") {
      yearD = payload.year;
      filterD = {};
    }
    panel.close();
    await syncDues();
    toast("Registro salvo.");
  });
}
function gridD(id) {
  const cells = monthRows(id);
  const html =
    '<div class="calendarD">' +
    cells
      .map(
        ({ m, x, state }) =>
          '<div class="' +
          (x && overdueD(x) ? "late" : state === "Pago" ? "paid" : "") +
          '"><b>' +
          m +
          "</b><small>" +
          state +
          "</small>" +
          (x && x.status !== "reverse"
            ? price(x.remaining || x.details.amount)
            : "") +
          "</div>",
      )
      .join("") +
    "</div>";
  const payers = [
    ...new Set(
      cells
        .filter((m) => m.x && m.x.status !== "reverse")
        .map((m) => m.x.details.person),
    ),
  ];
  modal(
    label(id) + " · " + yearD,
    html +
      (hasD("dues") || hasD("waive")
        ? dueBtn("Configurar meses", "setup", id)
        : "") +
      payers
        .map((p) => dueBtn("Ficha · " + esc(label(p)), "person", p))
        .join(""),
  );
}
function setupD(id) {
  let modes = {};
  if (hasD("dues"))
    modes = {
      charge: "Incluir meses",
      change: "Alterar valor",
      outside: "Fora do período",
    };
  if (hasD("waive")) modes.exempt = "Isentar";
  dForm(
    label(id) + " · " + yearD,
    select(
      "Ação",
      "mode",
      opts(modes),
      Object.keys(modes)[0],
      "Selecione",
      true,
    ) +
      check("Ano inteiro", "all", "yes", false) +
      '<div class="calendarD">' +
      monthsD.map((m, i) => check(m, "month", i + 1, false)).join("") +
      "</div>" +
      money("Mensalidade", "amount", annualPrice()) +
      input("Dia do vencimento", "day", "", 'type="number" min="1" max="31"') +
      select("Responsável", "payer", membersD(), id, "Selecione", true) +
      input("Motivo da alteração", "note"),
    "months",
    (f) => {
      const charging = ["charge", "change"].includes(f.get("mode")),
        value = cents(f.get("amount")),
        d = Number(f.get("day"));
      if (charging && (!d || !value)) throw Error("Informe o valor e o dia.");
      const plan = f.getAll("month").map((m) => ({
        amount: value,
        due:
          yearD +
          "-" +
          m.padStart(2, "0") +
          "-" +
          String(
            Math.min(d || 1, new Date(yearD, Number(m), 0).getDate()),
          ).padStart(2, "0"),
      }));
      return {
        member: id,
        payer: f.get("payer"),
        note: f.get("note"),
        mode: f.get("mode"),
        plan,
      };
    },
  );
  $("[name=all]").onchange = (e) =>
    document
      .querySelectorAll("[name=month]")
      .forEach((c) => (c.checked = e.target.checked));
}
function profileD(id) {
  const p = groupsD().find((p) => p.id === id);
  if (!p) return toast("Ficha indisponível.");
  const details = p.rows
    .map((x) => {
      const linked = ds.link.get(x.id);
      const text =
        esc(titleCash(x)) +
        "<small>" +
        esc(
          [
            linked ? label(linked.member) : "",
            dateBR(x.details.due),
            statusD(x),
            ds.proof.has(x.id) ? "Conferir Pix" : "",
          ]
            .filter(Boolean)
            .join(" · "),
        ) +
        "</small>";
      return (
        '<div class="row">' +
        (x.remaining > x.held && hasD("post")
          ? '<label class="check"><input type="checkbox" name="part" value="' +
            esc(x.id) +
            '" aria-label="' +
            esc(titleCash(x)) +
            '"></label>'
          : "") +
        '<div class="grow">' +
        text +
        "</div>" +
        dueBtn(price(x.remaining), "source", x.id) +
        "</div>"
      );
    })
    .join("");
  const contacts = ds.contacts.filter((c) => c.info.member === id);
  modal(
    p.name,
    (phoneSummary(find(id))
      ? "<small>" + phoneSummary(find(id)) + "</small>"
      : "") +
      "<b>" +
      price(p.amount) +
      " em aberto · " +
      price(p.late) +
      ' vencidos</b><div id="billD">' +
      details +
      "</div>" +
      (hasD("post") && p.rows.some((x) => x.remaining > x.held)
        ? dueBtn("Receber selecionados", "pay", id, "primary")
        : "") +
      (membersD().some((x) => x.id === id)
        ? dueBtn("Registrar contato", "contact", id)
        : "") +
      dueBtn("Revisar mensagem", "message", id) +
      dueBtn("Exportar ficha", "export", id) +
      contacts
        .map(
          (c) =>
            "<small>" +
            esc(
              [
                c.info.historical ? "Histórico" : dateBR(day(c.at)),
                c.info.note,
                c.info.follow ? "Retorno " + dateBR(c.info.follow) : "",
                c.info.promise ? "Promessa " + dateBR(c.info.promise) : "",
                admin ? label(c.by) : "",
              ]
                .filter(Boolean)
                .join(" · "),
            ) +
            "</small>",
        )
        .join(""),
  );
}
function planD() {
  const current = Number(todayD().slice(0, 4));
  const templates = {
    local: [
      ["07-07", 1500],
      ["08-07", 1500],
      ["09-27", 2500],
    ],
    congress: [
      ["01-31", 1300],
      ["02-28", 1300],
      ["03-20", 1300],
      ["04-12", 1600],
    ],
  };
  const add = (d = "", v = "") =>
    '<div class="pair">' +
    input("Vencimento", "due", d, 'type="date" required') +
    money("Valor", "amount", v, true) +
    '<button type="button" data-remove="yes" aria-label="Remover parcela">×</button></div>';
  dForm(
    "Nova campanha",
    select(
      "Modelo de parcelas",
      "template",
      opts({
        local: "Fardamento local",
        congress: "Fardamento congresso",
      }),
      "",
      "Personalizado",
    ) +
      input("Nome", "name", "", 'required maxlength="80"') +
      '<div id="partsD"></div>' +
      dueBtn("+ Parcela", "part") +
      "<details><summary>Modelo, foto e fornecedor</summary>" +
      input("Modelo", "model") +
      input("Foto", "photo", "", 'type="file" accept="image/*"') +
      input("Fornecedor", "supplier") +
      money("Custo unitário", "cost") +
      "</details>",
    "plan",
    async (f) => ({
      name: f.get("name"),
      model: f.get("model"),
      supplier: f.get("supplier"),
      photo: await imageData(f.get("photo")),
      cost: cents(f.get("cost")),
      plan: f
        .getAll("due")
        .map((due, i) => ({ due, amount: cents(f.getAll("amount")[i]) })),
    }),
  );
  $("#partsD").innerHTML = add();
  $("#partsD").onclick = (e) => {
    if (e.target.dataset.remove) e.target.parentNode.remove();
  };
  $('[data-act="due-part"]').onclick = (e) => {
    e.stopPropagation();
    $("#partsD").insertAdjacentHTML("beforeend", add());
  };
  $("[name=template]").onchange = (e) => {
    const list = templates[e.target.value];
    let yr = current;
    const base = e.target.selectedOptions[0].text;
    while (ds.campaigns.some((c) => c.name === base + " " + yr)) yr++;
    $("[name=name]").value = list ? base + " " + yr : "";
    $("#partsD").innerHTML = list
      ? list.map(([d, v]) => add(yr + "-" + d, v)).join("")
      : add();
  };
}
async function dueAction(act, id) {
  if (act === "home" || act === "cash" || act === "kitchen") {
    if (act === "home") {
      clearCollections();
      scopeD = id;
      route = "collect";
    } else if (act === "cash") {
      resetCash();
      teamId = id;
      route = "cash";
    } else {
      kt = id;
      ks = kdata = null;
      route = "cantina";
    }
    return draw();
  }
  if (!ds) return;
  const c = activeCampaign(),
    p = groupsD().find((p) => p.id === id);
  switch (act) {
    case "tab":
      tabD = id;
      filterD = {};
      break;
    case "annual":
      return newYearD();
    case "join": {
      const enrolled = enrolledD();
      return modal(
        "Adicionar participante",
        select(
          "Pessoa",
          "who",
          eligibleD().filter((p) => !enrolled.has(p.id)),
          "",
          "Selecione",
          true,
        ),
        "Continuar",
        (f) => {
          panel.close();
          setupD(f.get("who"));
        },
      );
    }
    case "closePlan":
      if (c && confirm((c.closed ? "Reabrir " : "Encerrar ") + c.name + "?")) {
        await callD("closePlan", {
          request: crypto.randomUUID(),
          rev: ds.rev,
          id: c.id,
        });
        await syncDues();
      }
      return;
    case "filter":
      return modal(
        "Filtros",
        tabD === "list"
          ? select(
              "Situação",
              "status",
              opts({
                open: "Em aberto",
                paid: "Em dia",
                late: "Vencidos",
                future: "A vencer",
                fresh: "Sem contato",
                follow: "Retorno hoje",
                promise: "Promessa vencida",
                review: "Conferir Pix",
              }),
              filterD.status,
              "Todas",
            ) +
              select(
                "Ordem",
                "sort",
                opts({ value: "Maior saldo", contact: "Contato mais antigo" }),
                filterD.sort,
                "Maior atraso",
              )
          : select(
              "Entrega",
              "delivery",
              opts(stagesD),
              filterD.delivery,
              "Todas",
            ),
        "Aplicar",
        (f) => {
          filterD = { ...filterD, ...Object.fromEntries(f) };
          panel.close();
          renderD();
        },
      );
    case "person":
      return profileD(id);
    case "grid":
      return gridD(id);
    case "setup":
      return setupD(id);
    case "contact":
      return dForm(
        "Contato · " + p.name,
        input("Observação", "note", "", 'required maxlength="500"') +
          input("Retorno", "follow", "", 'type="date"') +
          input("Promessa de pagamento", "promise", "", 'type="date"'),
        "contact",
        (f) => ({ ...Object.fromEntries(f), member: id }),
      );
    case "message": {
      const bills = p.rows.filter(
        (x) => x.remaining > x.held && !ds.proof.has(x.id),
      );
      if (!bills.length) throw Error("Nenhum saldo disponível para cobrança.");
      const text =
        "Olá, " +
        p.name +
        "! Tudo bem? Segue a relação de " +
        label(scopeD) +
        ":\n" +
        bills
          .map((x) => titleCash(x) + " — " + price(x.remaining - x.held))
          .join("\n") +
        "\nTotal em aberto: " +
        price(sumD(bills, (x) => x.remaining - x.held)) +
        ". Se já pagou, pode me enviar o comprovante?";
      return modal(
        "Revisar mensagem",
        '<textarea rows="8" name="text" aria-label="Mensagem">' +
          esc(text) +
          "</textarea>",
        "Copiar para WhatsApp",
        async (f) => {
          await navigator.clipboard.writeText(f.get("text"));
          panel.close();
          toast("Mensagem copiada.");
        },
      );
    }
    case "pay":
    case "source": {
      const ids = new FormData($("#panel form")).getAll("part");
      if (act === "pay" && ds.cash.locked) throw Error("Caixa fechado.");
      if (act === "pay" && !ids.length) throw Error("Marque as contas.");
      resetCash();
      teamId = scopeD;
      book = ds.cash;
      if (act === "pay") return payment(ids[0], ids);
      return detailsCash(getEntry(id));
    }
    case "plan":
      return planD();
    case "enroll":
      return dForm(
        c.name,
        select("Participante", "member", membersD(), "", "Selecione", true) +
          select(
            "Responsável",
            "payer",
            membersD(),
            "",
            "Próprio participante",
          ) +
          input("Tamanho", "size") +
          input(
            "Quantidade",
            "qty",
            1,
            'type="number" min="1" max="999" required',
          ),
        "enroll",
        (f) => ({ ...Object.fromEntries(f), id: c.id }),
      );
    case "info": {
      const list = ordersD(),
        out = list
          .map((o) => ds.index.get(o.supplier_bill))
          .filter((x) => x && x.status !== "reverse");
      return modal(
        c.name,
        (c.photo
          ? '<img alt="" class="tile" src="' + esc(c.photo) + '">'
          : "") +
          c.plan
            .map(
              (l, i) =>
                "<div>" +
                (i + 1) +
                " · " +
                dateBR(l.due) +
                " · " +
                price(l.amount) +
                "</div>",
            )
            .join("") +
          "<b>Fornecedor · " +
          esc(c.supplier || "—") +
          "</b><p>Pago " +
          price(sumD(out, (x) => x.details.amount - x.remaining)) +
          " · A pagar " +
          price(sumD(out, (x) => x.remaining)) +
          "</p><p>" +
          [...new Set(list.map((o) => o.size))]
            .map(
              (s) =>
                esc(s || "Sem tamanho") +
                " · " +
                sumD(
                  list.filter((o) => o.size === s),
                  (o) => o.qty,
                ),
            )
            .join(" / ") +
          "</p>",
      );
    }
    case "order": {
      const o = ds.orders.find((o) => o.id === id);
      const content =
        partsD(id)
          .map(
            (x) =>
              "<p>" +
              dateBR(x.details.due) +
              " · " +
              price(x.details.amount) +
              " · " +
              statusD(x) +
              "</p>",
          )
          .join("") +
        dueBtn("Ficha · " + esc(label(o.payer)), "person", o.payer) +
        (o.supplier_bill
          ? dueBtn("Conta do fornecedor", "source", o.supplier_bill)
          : "");
      if (!hasD("campaign"))
        return modal(
          label(o.member),
          content + "<b>" + stagesD[o.delivery] + "</b>",
        );
      return dForm(
        label(o.member),
        content +
          select(
            "Entrega",
            "delivery",
            opts(
              Object.fromEntries(
                Object.entries(stagesD).filter(([k]) => k !== "unknown"),
              ),
            ),
            o.delivery,
            "Selecione",
            true,
          ),
        "delivery",
        (f) => ({ id, delivery: f.get("delivery") }),
      );
    }
    case "export":
      return modal(
        "Baixar relação",
        dueBtn("Excel (.xlsx)", "xlsx", id) +
          dueBtn("Imprimir / Salvar PDF", "pdf", id),
      );
    case "xlsx":
    case "pdf":
      return reportD(act, id);
  }
  renderD();
}
