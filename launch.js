"use strict";
const launchBtn = (label, act, id = "", cls = "") =>
  btn(label, "launch-" + act, id, cls);
const csvColumns = "origem;tipo;pessoa;descricao;valor;vencimento";
function openingRows(text, team) {
  const lines = text
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\r?\n/);
  if (lines.shift()?.trim().toLowerCase() !== csvColumns)
    throw Error("Use o cabeçalho do modelo CSV.");
  return lines.map((line, i) => {
    const fields = line.split(";").map((v) =>
      v
        .trim()
        .replace(/^"(.*)"$/, "$1")
        .replaceAll('""', '"'),
    );
    const [source, raw, who, note, value, due] = fields;
    const kind = norm(raw);
    if (
      fields.length !== 6 ||
      !source ||
      !note ||
      !["dinheiro", "pix", "receber", "pagar"].includes(kind)
    )
      throw Error("Confira a linha " + (i + 2) + ".");
    const match = who
      ? list("person").filter(
          (o) =>
            associated(o, team) && (o.id === who || norm(o.name) === norm(who)),
        )
      : [];
    if (who && match.length !== 1)
      throw Error(
        "Linha " +
          (i + 2) +
          " · nome ausente ou repetido. Use o identificador do cadastro.",
      );
    const date = due.replace(/^(\d\d)\/(\d\d)\/(\d{4})$/, "$3-$2-$1");
    if (date && !/^\d{4}-\d\d-\d\d$/.test(date))
      throw Error("Confira o vencimento na linha " + (i + 2) + ".");
    return {
      source,
      kind,
      person: match[0]?.id || null,
      note,
      amount: cents(value),
      due: date || null,
    };
  });
}
async function openingRpc(t, op, body = {}) {
  const { data, error } = await db.rpc("abertura", { t, op, body });
  if (error)
    throw Error(
      error.code === "P0001"
        ? error.message
        : "Confira a conexão e consulte o histórico antes de repetir.",
    );
  return data;
}
function openingSummary(r) {
  const titles = {
    dinheiro: "Dinheiro",
    pix: "Pix",
    receber: "A receber",
    pagar: "A pagar",
  };
  return (
    "<b>Corte · " +
    dateBR(r.cutoff) +
    "</b>" +
    Object.entries(titles)
      .map(
        ([k, v]) =>
          '<div class="line"><span>' +
          v +
          "</span><b>" +
          price(r.totals[k]) +
          "</b></div>",
      )
      .join("")
  );
}
function openingForm() {
  if (!admin) return;
  modal(
    "Abertura do caixa",
    select("Ministério", "team", list("team"), "", "Selecione", true) +
      launchBtn("Histórico", "history") +
      input(
        "Data de corte",
        "cutoff",
        "",
        'type="date" required max="' + todayD() + '"',
      ) +
      launchBtn("Baixar modelo CSV", "template") +
      input(
        "Saldos e pendências",
        "file",
        "",
        'type="file" accept=".csv,text/csv" required',
      ),
    "Conferir lote",
    async (f) => {
      const file = f.get("file"),
        team = f.get("team");
      if (!file.size || file.size > 200000)
        throw Error("Confira o tamanho do CSV.");
      const body = {
        cutoff: f.get("cutoff"),
        rows: openingRows(await file.text(), team),
      };
      const preview = await openingRpc(team, "preview", body);
      if (!admin || !panel.open) return;
      if (preview.applied)
        return modal("Lote já registrado", openingSummary(preview));
      modal(
        "Conferir · " + label(team),
        openingSummary(preview) +
          '<div class="list">' +
          body.rows
            .map(
              (r) =>
                '<div class="row"><span class="grow">' +
                esc(r.source) +
                " · " +
                esc(r.note) +
                "<small>" +
                esc(
                  [r.kind, r.person ? label(r.person) : "", dateBR(r.due)]
                    .filter(Boolean)
                    .join(" · "),
                ) +
                "</small></span>" +
                price(r.amount) +
                "</div>",
            )
            .join("") +
          "</div>" +
          check("Conferi os saldos e as pendências", "reviewed", "yes", false),
        "Confirmar abertura",
        async (review) => {
          if (!review.has("reviewed"))
            throw Error("Confira o lote antes de confirmar.");
          const result = await openingRpc(team, "apply", {
            ...body,
            approved: true,
          });
          panel.close();
          resetCash();
          clearCollections();
          toast(
            result.repeated ? "Lote já registrado." : "Abertura registrada.",
          );
        },
      );
    },
  );
}
// Recognize a pending Pix only once, on proof or confirmation. Reverse on the reversal date.
function flowRows(rows) {
  const source = new Map(),
    active = new Map(),
    out = [];
  for (const e of [...rows].sort((a, b) => a.seq - b.seq)) {
    const d = e.details,
      linked = source.get(d.target),
      origin = linked || e;
    source.set(e.id, e);
    let cash = 0,
      pix = 0;
    if (["pay", "move", "bill"].includes(e.op)) {
      cash = e.cash || 0;
      pix = d.status === "waiting" ? 0 : e.pix || 0;
      active.set(e.id, { cash, pix });
    } else if (
      linked &&
      ["verify", "proof"].includes(e.op) &&
      linked.details.status === "waiting" &&
      !active.get(linked.id)?.pix
    ) {
      pix = linked.pix;
      active.set(linked.id, { cash: 0, pix });
    } else if (e.op === "reverse" && linked) {
      const old = active.get(linked.id);
      cash = -(old?.cash || 0);
      pix = -(old?.pix || 0);
      active.delete(linked.id);
    }
    if (!cash && !pix) continue;
    const lineBills = (origin.details.lines || [])
      .map((l) => source.get(l.id))
      .filter(Boolean);
    const kind =
      e.op === "reverse"
        ? "Estorno"
        : origin.op === "move"
          ? ["initial", "bank"].includes(origin.details.type)
            ? "Abertura"
            : "Transferência"
          : origin.details.type === "credit"
            ? "Crédito"
            : cash + pix > 0
              ? "Recebimento"
              : "Despesa";
    out.push({
      id: e.id,
      day: day(e.at_time),
      label: titleCash(origin),
      kind,
      cash,
      pix,
      seq: e.seq,
      refs:
        lineBills.map((x) => titleCash(x) + " #" + x.seq).join(" / ") ||
        origin.details.reference ||
        "",
      person: personCash(origin),
      source: origin.id,
    });
  }
  return out;
}
function periodData(rows, from, to) {
  const before = rows.filter((x) => x.day < from),
    period = rows.filter((x) => x.day >= from && x.day <= to);
  const totals = (list) => [
    sumD(list, (x) => x.cash),
    sumD(list, (x) => x.pix),
  ];
  const start = totals(before),
    change = totals(period);
  const summary = [
    ["Saldo anterior", ...start],
    ...[
      "Abertura",
      "Recebimento",
      "Despesa",
      "Transferência",
      "Crédito",
      "Estorno",
    ].map((kind) => [kind, ...totals(period.filter((x) => x.kind === kind))]),
    ["Saldo final", start[0] + change[0], start[1] + change[1]],
  ];
  return { period, summary };
}
function statement() {
  const t = teamId;
  const date = todayD();
  modal(
    "Prestação de contas",
    input(
      "De",
      "from",
      criteria.from || date.slice(0, 8) + "01",
      'type="date" required',
    ) + input("Até", "to", criteria.to || date, 'type="date" required'),
    "Conferir período",
    async (f) => {
      const from = f.get("from"),
        to = f.get("to");
      if (from > to) throw Error("Confira o período.");
      const fresh = await cashRpc("read");
      if (t !== teamId || !panel.open) return;
      book = fresh;
      const { summary, period } = periodData(flowRows(book.rows), from, to);
      const title = dateBR(from) + " a " + dateBR(to);
      modal(
        "Prestação de contas",
        "<small>" +
          esc(label(t)) +
          " · " +
          title +
          "</small>" +
          summary
            .map(
              ([name, c, p]) =>
                '<div class="line"><span>' +
                name +
                "</span><b>" +
                price(c + p) +
                "</b></div>",
            )
            .join("") +
          "<small>Dinheiro " +
          price(summary.at(-1)[1]) +
          " · Pix " +
          price(summary.at(-1)[2]) +
          "</small>" +
          select(
            "Documento",
            "type",
            opts({
              summary: "Resumo da liderança",
              detail: "Detalhes da tesouraria",
            }),
            "summary",
            "Selecione",
            true,
          ) +
          '<div class="pair">' +
          launchBtn("Excel", "xlsx") +
          launchBtn("Salvar PDF", "pdf") +
          "</div>" +
          '<div id="detailChoices"><input type="search" placeholder="Buscar lançamento" aria-label="Buscar lançamento" id="flowQuery">' +
          check("Selecionar todos", "allFlows", "yes", true) +
          '<div class="flowList">' +
          period
            .map(
              (x) =>
                '<div class="row">' +
                check(
                  "#" + x.seq + " · " + x.kind + " · " + price(x.cash + x.pix),
                  "flows",
                  x.id,
                  true,
                ) +
                launchBtn("Origem", "source", x.source) +
                "</div>",
            )
            .join("") +
          "</div></div>",
      );
      const form = $("#panel form");
      const box = $(".flowList"),
        nodes = [...box.children],
        q = $("#flowQuery");
      pageStates.delete("flow");
      q.oninput = () => {
        const hits = nodes.filter((n, i) =>
          Number.isFinite(
            personRank(
              [
                n.textContent,
                period[i].person,
                period[i].label,
                period[i].refs,
              ].join(" "),
              q.value,
            ),
          ),
        );
        pageNodes(box, nodes, hits, "flow", q.value);
      };
      q.oninput();
      form.elements.allFlows.onchange = (e) =>
        form
          .querySelectorAll("[name=flows]")
          .forEach((el) => (el.checked = e.target.checked));
      for (const action of ["xlsx", "pdf"])
        form.querySelector('[data-act="launch-' + action + '"]').onclick = (
          e,
        ) => {
          e.stopPropagation();
          if (t !== teamId || !permits("finance")) return;
          const ids = new Set(new FormData(form).getAll("flows"));
          const data =
            form.elements.type.value === "detail"
              ? [
                  "Movimentos · " + title,
                  [
                    "Data",
                    "Nº",
                    "Tipo",
                    "Pessoa",
                    "Descrição",
                    "Origem",
                    "Dinheiro",
                    "Pix",
                  ],
                  period
                    .filter((x) => ids.has(x.id))
                    .map((x) => [
                      dateBR(x.day),
                      String(x.seq),
                      x.kind,
                      x.person,
                      x.label,
                      x.refs,
                      x.cash / 100,
                      x.pix / 100,
                    ]),
                  [6, 7],
                ]
              : [
                  "Resumo · " + title,
                  ["Posição", "Dinheiro", "Pix", "Total"],
                  summary.map(([name, c, p]) => [
                    name,
                    c / 100,
                    p / 100,
                    (p + c) / 100,
                  ]),
                  null,
                ];
          try {
            reportD(action, null, "cash", data);
          } catch (err) {
            $(".warn").textContent = err.message;
          }
        };
      const toggle = () => {
        const show = form.elements.type.value === "detail";
        $("#detailChoices").hidden = !show;
        form.elements.allFlows.parentElement.hidden = !show;
      };
      form.elements.type.onchange = toggle;
      toggle();
    },
  );
}
async function launchAction(act, id) {
  if (act === "statement" && permits("finance")) return statement();
  if (act === "source" && permits("finance")) return detailsCash(getEntry(id));
  if (act === "paper" && kr("counter")) {
    const first = window.prompt("Primeiro número da ficha", "1");
    if (first === null) return;
    if (!/^[1-9][0-9]{0,7}$/.test(first))
      throw Error("Confira o número inicial.");
    const w = window.open("", "_blank");
    if (!w) throw Error("Permita abrir a impressão.");
    w.opener = null;
    w.document.write(
      '<!doctype html><meta charset="utf-8"><title>Ficha da cantina</title><style>body{font:13px Arial}table{border-collapse:collapse;width:100%}td,th{border:1px solid #333;height:29px;text-align:center}th{height:24px}td:nth-child(2){width:24%}td:nth-child(3){width:25%}@page{size:A4;margin:12mm}</style><h2>Âncora · ' +
        esc(label(kt)) +
        " · Cantina</h2><p>Data ____/____/______ &nbsp; Equipe _______________________ &nbsp; Folha ______</p><table><tr><th>Ficha</th><th>Responsável</th><th>Itens / entrega</th><th>Dinheiro</th><th>Pix</th><th>Fiado</th><th>Revisado</th></tr>" +
        Array.from(
          { length: 24 },
          (_, i) =>
            "<tr><td>" +
            (Number(first) + i) +
            "</td>" +
            "<td></td>".repeat(6) +
            "</tr>",
        ).join("") +
        "</table><p>Totais &nbsp; Dinheiro ____________ &nbsp; Pix ____________ &nbsp; Fiado ____________</p>",
    );
    w.document.close();
    w.print();
    return;
  }
  if (!admin) return;
  if (act === "open") return openingForm();
  if (act === "history") {
    const team = $("#panel [name=team]").value;
    if (!team) throw Error("Selecione o ministério.");
    const r = await openingRpc(team, "history");
    if (panel.open)
      modal(
        "Histórico · " + label(team),
        r
          ? openingSummary(r) +
              r.links
                .map(
                  (l) =>
                    "<small>" +
                    esc(l.source) +
                    " · " +
                    esc(l.entry) +
                    "</small>",
                )
                .join("")
          : "Nenhuma abertura registrada.",
      );
    return;
  }
  if (act === "template") {
    const a = document.createElement("a");
    a.download = "Ancora-abertura.csv";
    a.href = URL.createObjectURL(
      new Blob(["\uFEFF" + csvColumns + "\r\n"], { type: "text/csv" }),
    );
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }
}
