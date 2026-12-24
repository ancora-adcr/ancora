"use strict";
function pin(html, top = false) {
  const form = panel.querySelector("form");
  if (top) form.querySelector(".stack").insertAdjacentHTML("beforebegin", html);
  else form.querySelector("footer").insertAdjacentHTML("beforeend", html);
  icons();
}
function bucket(rows, key) {
  const map = new Map();
  for (const row of rows) {
    const k = key(row);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(row);
  }
  return [...map];
}
const dueKind = (x) =>
  x.details.category?.trim() ||
  (ds.link.get(x.id)?.slot?.length === 7 ? "Mensalidade" : "Outros");
const dueSum = (rows) => sumD(rows, (x) => x.remaining);
const pendingPix = (x) => !!x.held || ds.proof.has(x.id);
function dueCategories(p) {
  return bucket(p.rows, dueKind).sort(
    (a, b) =>
      Number(b[1].some(overdueD)) - Number(a[1].some(overdueD)) ||
      dueSum(b[1]) - dueSum(a[1]) ||
      Number(b[1].some(pendingPix)) - Number(a[1].some(pendingPix)),
  );
}
function debtLine(p) {
  return dueCategories(p)
    .filter(([, rows]) => dueSum(rows) || rows.some(pendingPix))
    .map(
      ([k, rows]) =>
        '<span class="origin55 ' +
        (rows.some(overdueD)
          ? "red55"
          : rows.some(pendingPix)
            ? "blue55"
            : "gold55") +
        '">' +
        esc(k) +
        " " +
        (dueSum(rows) ? price(dueSum(rows)) : "· Conferir Pix") +
        "</span>",
    )
    .join("");
}
function billTone(x) {
  return overdueD(x)
    ? "red55"
    : pendingPix(x)
      ? "blue55"
      : x.remaining
        ? "gold55"
        : "green55";
}
function billCell(x, caption, grid) {
  const canPay = x.remaining > x.held && hasD("post") && !ds.cash.locked;
  const when = x.details.due ? dateBR(x.details.due) : "";
  const desc = [
    statusD(x),
    !grid && when,
    overdueD(x) && statusD(x) !== "Vencido" && "Vencido",
  ]
    .filter(Boolean)
    .join(" · ");
  const value = x.remaining ? price(x.remaining) : "";
  const body =
    "<b>" +
    esc(caption) +
    "</b><small>" +
    esc(desc) +
    "</small>" +
    (value ? "<span>" + value + "</span>" : "");
  const cls = "cell55 " + billTone(x);
  if (!canPay) return dueBtn(body, "source", x.id, cls);
  return (
    '<label class="' +
    cls +
    '"><input type="checkbox" name="part" value="' +
    esc(x.id) +
    '" aria-label="' +
    esc(titleCash(x)) +
    '">' +
    body +
    "</label>"
  );
}
function categoryBlock(k, rows, open) {
  const total = dueSum(rows),
    review = rows.some(pendingPix);
  const monthly =
    k === "Mensalidade" &&
    rows.every((x) => /^\d{4}-\d{2}$/.test(ds.link.get(x.id)?.slot));
  const symbol = monthly
    ? "calendar-days"
    : k === "Cantina"
      ? "utensils"
      : norm(k).includes("fardamento")
        ? "shirt"
        : "receipt";
  const byDate = (a, b) =>
    (a.details.due || "").localeCompare(b.details.due || "");
  const dates = paymentsD();
  const sorted = rows
    .slice()
    .sort(
      (a, b) =>
        Number(overdueD(b) || false) - Number(overdueD(a) || false) ||
        b.remaining - a.remaining ||
        (a.remaining
          ? byDate(a, b)
          : (dates.get(b.id) || "").localeCompare(dates.get(a.id) || "")),
    );
  let body = "";
  if (monthly) {
    for (const [key, group] of bucket(
      sorted,
      (x) =>
        ds.link.get(x.id).slot.slice(0, 4) + " · " + ds.link.get(x.id).member,
    )) {
      const link = ds.link.get(group[0].id),
        year = key.slice(0, 4);
      body +=
        "<small>" +
        year +
        (link.member !== group[0].details.person
          ? " · " + esc(label(link.member))
          : "") +
        '</small><div class="month55">' +
        monthsD
          .map((name, i) => {
            const x = group.find(
              (b) => Number(ds.link.get(b.id).slot.slice(-2)) === i + 1,
            );
            return x
              ? billCell(x, name, true)
              : '<span class="cell55 muted55">' +
                  name +
                  "<small>—</small></span>";
          })
          .join("") +
        "</div>";
    }
  } else {
    const row = (x) => {
      const link = ds.link.get(x.id),
        other =
          link && link.member !== x.details.person
            ? label(link.member) + " · "
            : "";
      return billCell(
        x,
        other +
          (titleCash(x).startsWith(k + " · ")
            ? titleCash(x).slice(k.length + 3)
            : titleCash(x)),
        false,
      );
    };
    const paid = sorted.filter((x) => !x.remaining && !pendingPix(x));
    body =
      sorted
        .filter((x) => x.remaining || pendingPix(x))
        .map(row)
        .join("") +
      (paid.length
        ? "<details><summary>Pagos (" +
          paid.length +
          ")</summary>" +
          paid.map(row).join("") +
          "</details>"
        : "");
  }
  const tone = rows.some(overdueD)
    ? "red55"
    : review
      ? "blue55"
      : total
        ? "gold55"
        : "green55";
  return (
    '<details class="category55" ' +
    (open ? "open" : "") +
    "><summary>" +
    icon(symbol) +
    "<span>" +
    esc(k) +
    '</span><b class="' +
    tone +
    '">' +
    (total ? price(total) : review ? "Conferir Pix" : "Pago") +
    "</b></summary>" +
    body +
    "</details>"
  );
}
function profileD(id) {
  const p = groupsD().find((p) => p.id === id);
  if (!p) return toast("Ficha indisponível.");
  const last = p.last?.info,
    contacts = ds.contacts.filter((c) => c.info.member === id),
    person = find(id);
  const note = [
    p.rows.some(pendingPix) ? "Conferir Pix" : "",
    p.earliest ? "Desde " + dateBR(p.earliest) : "",
    last
      ? last.historical
        ? "Contato anterior"
        : "Contato " + dateBR(day(p.last.at))
      : "Sem contato",
    last?.promise ? "Promessa " + dateBR(last.promise) : "",
    last?.follow ? "Retorno " + dateBR(last.follow) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const cats = dueCategories(p),
    ongoing = cats.filter(([, r]) => dueSum(r) || r.some(pendingPix)),
    paid = cats.filter(([, r]) => !dueSum(r) && !r.some(pendingPix));
  const rows =
    ongoing
      .map(([k, r]) => categoryBlock(k, r, ongoing.length === 1))
      .join("") +
    (paid.length
      ? "<details><summary>Quitados (" +
        paid.length +
        ")</summary>" +
        paid.map(([k, r]) => categoryBlock(k, r, false)).join("") +
        "</details>"
      : "");
  modal(p.name, '<div id="billD">' + rows + "</div>");
  const held = sumD(p.rows, (x) => x.held || 0),
    future = sumD(
      p.rows.filter((x) => x.details.due >= todayD()),
      (x) => x.remaining - x.held,
    );
  const rest = p.amount - held - future - p.late;
  const badge = (name, v, cls) =>
    '<span class="' + cls + '">' + name + " <b>" + price(v) + "</b></span>";
  pin(
    '<div class="summary55"><strong>' +
      price(p.amount) +
      " em aberto</strong>" +
      (isFormer(person, scopeD) ? " · Ex-participante" : "") +
      "<div>" +
      badge("Vencido", p.late, "red55") +
      badge("A vencer ou hoje", future, "gold55") +
      (rest ? badge("Sem data", rest, "muted55") : "") +
      (held ? badge("Pix", held, "blue55") : "") +
      "</div><small>" +
      esc(note) +
      "</small></div>",
    true,
  );
  const payable =
    p.rows.some((x) => x.remaining > x.held) && hasD("post") && !ds.cash.locked;
  pin(
    '<div class="compactActions">' +
      (payable ? dueBtn("Receber", "pay", id, "primary") : "") +
      (membersD().some((x) => x.id === id)
        ? dueBtn("Contato", "contact", id)
        : "") +
      (p.rows.some((x) => x.remaining > x.held && !ds.proof.has(x.id))
        ? dueBtn("Mensagem", "message", id)
        : "") +
      '<button type="button" id="more55">Mais</button></div><div id="extra55" hidden>' +
      personEditD(id) +
      dueBtn("Exportar ficha", "export", id) +
      (phoneSummary(person) ? "<p>" + phoneSummary(person) + "</p>" : "") +
      '<button type="button" id="showHistory57">Histórico</button></div>',
  );
  $("#showHistory57").onclick = () => historyD(p, contacts);
  $("#more55").onclick = () => {
    $("#extra55").hidden = !$("#extra55").hidden;
    $("#more55").textContent = $("#extra55").hidden ? "Mais" : "Voltar";
  };
  const form = panel.querySelector("form");
  function update() {
    const ids = new Set(new FormData(form).getAll("part"));
    const amount = sumD(
      p.rows.filter((x) => ids.has(x.id)),
      (x) => x.remaining - x.held,
    );
    const receive = form.querySelector('[data-act="due-pay"]');
    if (receive) {
      receive.disabled = !amount;
      receive.textContent = amount ? "Receber " + price(amount) : "Receber";
    }
  }
  form.onchange = update;
  update();
}
function isFormer(p, t) {
  return (
    !!p?.data?.periods?.some((v) => v.team === t && v.event === "exit") &&
    !p.data.teams?.includes(t)
  );
}
function previousTeams(p) {
  return [...new Set((p?.data.periods || []).map((e) => e.team))].filter((t) =>
    isFormer(p, t),
  );
}
function rosterFields(o) {
  const events = o?.data.periods || [],
    current = o?.data.teams || [];
  const teams = list("team");
  return (
    '<fieldset class="participation55"><legend>Ministérios</legend>' +
    teams
      .map((t) => {
        const active = current.includes(t.id),
          former = isFormer(o, t.id);
        return (
          '<div class="team55" data-team="' +
          esc(t.id) +
          '">' +
          check(t.name, "teams", t.id, active) +
          (o
            ? '<button class="toggle55" type="button">' +
              (active
                ? "Registrar saída"
                : former
                  ? "Retornar"
                  : "Participar") +
              "</button>"
            : "") +
          '<div class="transition55" hidden></div></div>'
        );
      })
      .join("") +
    "</fieldset>" +
    (events.length
      ? "<details><summary>Histórico de participação</summary>" +
        events
          .slice()
          .reverse()
          .map(
            (e) =>
              "<p>" +
              esc(
                [
                  e.date ? dateBR(e.date) : "Data não informada",
                  label(e.team),
                  {
                    join: "Entrada",
                    exit: "Saída",
                    return: "Retorno",
                    correction: "Saída corrigida",
                  }[e.event],
                  e.cutoff && "Até " + e.cutoff.split("-").reverse().join("/"),
                  e.note,
                ]
                  .filter(Boolean)
                  .join(" · "),
              ) +
              "</p>",
          )
          .join("") +
        "</details>"
      : "")
  );
}
function bindRoster(o) {
  if (!o) return;
  for (const row of panel.querySelectorAll(".team55")) {
    const team = row.dataset.team,
      box = row.querySelector(".transition55"),
      field = row.querySelector("input"),
      button = row.querySelector("button"),
      initial = field.checked;
    const title = button.textContent;
    button.onclick = () => field.click();
    const former = isFormer(o, team);
    if (former) {
      const line = document.createElement("div");
      line.className = "correct58";
      line.innerHTML =
        '<small>Ex-participante</small><button type="button">Corrigir saída</button>';
      row.insertBefore(line, box);
      line.querySelector("button").onclick = () => {
        field.click();
        box.dataset.correct = "yes";
        box.innerHTML =
          "<strong>Participante atual</strong>" +
          input("Observação", "note55", "", "maxlength=180");
      };
    }
    field.onchange = () => {
      const changed = initial !== field.checked,
        today = todayD();
      if (field.checked && field.form.dataset.archive) {
        delete field.form.dataset.archive;
        field.form.querySelector("footer .primary").textContent = "Salvar";
      }
      delete box.dataset.correct;
      if (former) row.querySelector(".correct58").hidden = changed;
      box.hidden = !changed;
      button.textContent = changed ? "Desfazer" : title;
      box.innerHTML = !changed
        ? ""
        : input(
            initial
              ? "Data da saída"
              : isFormer(o, team)
                ? "Data de retorno"
                : "Data de entrada",
            "date55",
            today,
            'type="date" required max="' + today + '"',
          ) +
          (initial
            ? input(
                "Último mês devido",
                "cut55",
                today.slice(0, 7),
                'type="month" required max="' + today.slice(0, 7) + '"',
              )
            : "") +
          input("Observação", "note55", "", "maxlength=180");
      if (initial && changed)
        box.querySelector("[name=date55]").onchange = (e) => {
          const cut = box.querySelector("[name=cut55]");
          cut.value = cut.max = e.target.value.slice(0, 7);
        };
    };
  }
}
async function participationChanges(o, data) {
  const changed = {};
  if (!o) return changed;
  const notices = [];
  for (const row of panel.querySelectorAll(".team55")) {
    const t = row.dataset.team,
      box = row.querySelector(".transition55");
    if (box.hidden) continue;
    const read = (n) => box.querySelector('[name="' + n + '"]')?.value;
    const item = (changed[t] = { date: read("date55"), note: read("note55") });
    if (box.dataset.correct) item.correction = true;
    if (!data.teams.includes(t)) {
      item.cutoff = read("cut55");
      const rights = model.rights?.[t] || [];
      let msg = label(t) + " · Saída em " + dateBR(item.date);
      if (admin || (rights.includes("collect") && rights.includes("finance"))) {
        const { data: snap, error } = await db.rpc("cobrancas", {
          t,
          op: "read",
          body: {},
        });
        if (error || !snap?.months)
          throw Error("Não foi possível conferir as mensalidades.");
        const bills = new Map(snap.cash.rows.map((x) => [x.id, x]));
        const later = snap.months
          .filter(
            (m) =>
              m.member === o.id &&
              m.status === "charge" &&
              /^\d{4}-\d{2}$/.test(m.slot) &&
              m.slot > item.cutoff,
          )
          .sort((a, b) => a.slot.localeCompare(b.slot));
        const remove = later
          .map((m) => bills.get(m.bill))
          .filter(
            (x) =>
              x &&
              x.status !== "reverse" &&
              x.remaining > 0 &&
              !x.held &&
              x.remaining === x.details.amount,
          );
        item.bills = remove.map((b) => b.id);
        if (
          remove.length &&
          !admin &&
          !["dues", "reverse"].every((k) => rights.includes(k))
        )
          throw Error(
            "Peça a saída a quem pode ajustar e estornar mensalidades.",
          );
        msg +=
          "\nFora do período: " +
          remove.length +
          " mensalidade(s) · " +
          price(dueSum(remove));
        if (later.length > remove.length)
          msg +=
            "\nPreservadas após o corte: " + (later.length - remove.length);
        msg +=
          "\nEm aberto como responsável: " +
          price(
            dueSum(
              snap.cash.rows.filter(
                (x) =>
                  x.op === "bill" &&
                  x.details.type === "in" &&
                  x.status !== "reverse" &&
                  x.details.person === o.id &&
                  !item.bills.includes(x.id),
              ),
            ),
          );
      }
      notices.push(msg);
    }
  }
  if (
    notices.length &&
    !confirm(
      notices.join("\n\n") +
        (panel.querySelector("form").dataset.archive
          ? "\n\nConfirmar saída e arquivamento?"
          : "\n\nConfirmar saída?"),
    )
  )
    return null;
  return changed;
}
function permissions55(render) {
  const groups = [
    ["Cobranças e campanhas", ["collect", "dues", "waive", "campaign"]],
    ["Cantina", ["counter", "kitchen", "shift"]],
    [
      "Caixa",
      [
        "finance",
        "post",
        "attach",
        "verify",
        "reverse",
        "close",
        "reopen",
        "credit",
      ],
    ],
    ["Pessoas e acessos", ["view", "create", "edit", "manage"]],
  ];
  return groups
    .map(
      ([name, keys]) =>
        '<details name="perm' +
        permSeq +
        '" class="perm55"><summary>' +
        name +
        " <small></small></summary>" +
        keys.map((key) => render(key, rules[key])).join("") +
        "</details>",
    )
    .join("");
}
let permSeq = 0;
function countRights() {
  for (const d of panel.querySelectorAll(".perm55")) {
    const fields = [...d.querySelectorAll("select,input")];
    const n = fields.filter((x) =>
      x.type === "checkbox" ? x.checked : x.value,
    ).length;
    d.querySelector("small").textContent = n + " / " + fields.length;
  }
}
function shifts55() {
  const groups = bucket(kdata.shifts, (s) => dateK(s.starts).slice(3, 10));
  return groups
    .map(
      ([period, items], i) =>
        '<details name="shifts55" ' +
        (i === 0 ? "open" : "") +
        "><summary>" +
        esc(period) +
        " · " +
        items.length +
        "</summary>" +
        items
          .map((s) =>
            kit(
              dateK(s.starts) + (s.closed ? " · Encerrada" : " · Aberta"),
              "choose",
              s.id,
            ),
          )
          .join("") +
        "</details>",
    )
    .join("");
}
