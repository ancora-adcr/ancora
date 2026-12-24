"use strict";
// Stored ZIP entries keep exports local. Text cells are never formulas.
function workbook(rows) {
  const xml = (v) =>
    esc(String(v ?? "").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ""));
  const ns = "http://schemas.openxmlformats.org/",
    rel = ns + "officeDocument/2006/relationships/",
    main = ns + "spreadsheetml/2006/main";
  const links = (type, path) =>
    '<Relationships xmlns="' +
    ns +
    'package/2006/relationships"><Relationship Id="rId1" Type="' +
    rel +
    type +
    '" Target="' +
    path +
    '"/></Relationships>';
  const files = {
    "[Content_Types].xml":
      '<Types xmlns="' +
      ns +
      'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    "_rels/.rels": links("officeDocument", "xl/workbook.xml"),
    "xl/workbook.xml":
      '<workbook xmlns="' +
      main +
      '" xmlns:r="' +
      rel.slice(0, -1) +
      '"><sheets><sheet name="Relação" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": links("worksheet", "worksheets/sheet1.xml"),
    "xl/worksheets/sheet1.xml":
      '<worksheet xmlns="' +
      main +
      '"><cols><col min="1" max="26" width="22" customWidth="1"/></cols><sheetData>' +
      rows
        .map(
          (r, i) =>
            '<row r="' +
            (i + 1) +
            '">' +
            r
              .map((v) =>
                typeof v === "number"
                  ? "<c><v>" + v + "</v></c>"
                  : '<c t="inlineStr"><is><t>' + xml(v) + "</t></is></c>",
              )
              .join("") +
            "</row>",
        )
        .join("") +
      "</sheetData></worksheet>",
  };
  const chunks = [],
    directory = [],
    enc = new TextEncoder(),
    le = (n, b = 4) => Uint8Array.from({ length: b }, (_, i) => n >>> (8 * i)),
    word = (n) => le(n, 2);
  let offset = 0,
    count = 0;
  for (const [path, source] of Object.entries(files)) {
    const bytes = enc.encode(source),
      name = enc.encode(path);
    let crc = -1;
    for (const value of bytes) {
      crc ^= value;
      for (let i = 0; i < 8; i++)
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    const fields = [
      word(20),
      word(0),
      word(0),
      word(0),
      word(33),
      le(~crc),
      le(bytes.length),
      le(bytes.length),
      word(name.length),
      word(0),
    ];
    chunks.push(le(0x04034b50), ...fields, name, bytes);
    directory.push(
      le(0x02014b50),
      word(20),
      ...fields,
      new Uint8Array(10),
      le(offset),
      name,
    );
    offset += 30 + name.length + bytes.length;
    count++;
  }
  return new Blob(
    [
      ...chunks,
      ...directory,
      le(0x06054b50),
      le(0),
      word(count),
      word(count),
      le(directory.reduce((n, x) => n + x.length, 0)),
      le(offset),
      word(0),
    ],
    {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    },
  );
}
function dataD(id) {
  if (id) {
    const p = groupsD().find((p) => p.id === id);
    return [
      p.name,
      [
        "Participante",
        "Origem",
        "Data",
        "Vencimento",
        "Valor",
        "Recebido",
        "Saldo",
        "Situação",
      ],
      p.rows.map((x) => [
        label(ds.link.get(x.id)?.member || id),
        titleCash(x),
        dateBR(x.details.origin),
        dateBR(x.details.due),
        x.details.amount / 100,
        (x.details.amount - x.remaining) / 100,
        x.remaining / 100,
        statusD(x),
      ]),
      [4, 5, 6],
    ];
  }
  if (tabD === "months") {
    const indices = monthColumnsD();
    const rows = annualD().map((p) => {
      const all = monthRows(p.id),
        cells = indices.map((i) => all[i]);
      return [
        p.name,
        ...cells.map(({ x, state }) =>
          x && x.status !== "reverse"
            ? x.remaining === 0 && !ds.proof.has(x.id)
              ? x.details.amount / 100
              : state + " · " + price(x.details.amount - x.remaining)
            : state,
        ),
        p.amount / 100,
      ];
    });
    return [
      "Mensalidades · " +
        yearD +
        (filterD.month ? " · " + monthsD[filterD.month - 1] : ""),
      ["Participante", ...indices.map((i) => monthsD[i]), "Saldo"],
      rows,
      Array.from({ length: indices.length + 1 }, (_, i) => i + 1),
    ];
  }
  if (tabD === "orders")
    return [
      activeCampaign()?.name || "Campanhas",
      [
        "Participante",
        "Responsável",
        "Tamanho",
        "Qtd.",
        "Entrega",
        "Parcelas",
        "Recebido",
        "Saldo",
      ],
      ordersD().map((o) => {
        const b = o.rows;
        return [
          label(o.member),
          label(o.payer),
          o.size,
          o.qty,
          stagesD[o.delivery],
          b.map((x) => dateBR(x.details.due) + " " + statusD(x)).join(" / "),
          sumD(b, (x) =>
            x.status !== "reverse" ? x.details.amount - x.remaining : 0,
          ) / 100,
          sumD(b, (x) => x.remaining) / 100,
        ];
      }),
      [3, 6, 7],
    ];
  const groups = selectedD(),
    categories = [
      ...new Set(groups.flatMap((p) => p.rows.map((x) => dueKind(x)))),
    ];
  return [
    "Cobranças",
    [
      "Responsável",
      "Mais antigo",
      "Contato",
      "Vencido",
      "Em aberto",
      ...categories,
    ],
    groups.map((p) => [
      p.name,
      dateBR(p.earliest),
      p.last
        ? p.last.info.historical
          ? "Histórico"
          : dateBR(day(p.last.at))
        : "",
      p.late / 100,
      p.amount / 100,
      ...categories.map(
        (c) =>
          sumD(
            p.rows.filter((x) => dueKind(x) === c),
            (x) => x.remaining,
          ) / 100,
      ),
    ]),
    Array.from({ length: 2 + categories.length }, (_, i) => i + 3),
  ];
}
function reportD(format, id, source = "collections", supplied = null) {
  const [title, headers, rows, cols] =
    supplied ||
    (source === "cash"
      ? cashDataD()
      : source === "kitchen"
        ? kitchenDataD()
        : dataD(id));
  const total = headers.map((_, i) =>
    i === 0
      ? "Total"
      : cols?.includes(i)
        ? Math.round(
            sumD(rows, (r) => (typeof r[i] === "number" ? r[i] : 0)) * 100,
          ) / 100
        : "",
  );
  if (!id && source === "collections" && tabD === "months")
    monthColumnsD().forEach((i, col) => {
      total[col + 1] =
        sumD(annualD(), (p) => {
          const x = monthRows(p.id)[i].x;
          return x && x.status !== "reverse"
            ? x.details.amount - x.remaining
            : 0;
        }) / 100;
    });
  const heading = [
    title,
    label(source === "cash" ? teamId : source === "kitchen" ? kt : scopeD),
    dateBR(todayD()),
    "Valores em R$",
  ];
  if (format === "xlsx") {
    const url = URL.createObjectURL(
        workbook([heading, headers, ...rows, ...(cols ? [total] : [])]),
      ),
      a = document.createElement("a");
    a.href = url;
    a.download = "Ancora-" + todayD() + ".xlsx";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return;
  }
  const w = window.open("", "_blank");
  if (!w) throw Error("Permita abrir a janela de impressão.");
  w.opener = null;
  const row = (r, tag) =>
    "<tr>" +
    r
      .map(
        (v) =>
          "<" +
          tag +
          ">" +
          esc(
            typeof v === "number"
              ? v.toLocaleString("pt-BR", { minimumFractionDigits: 2 })
              : v,
          ) +
          "</" +
          tag +
          ">",
      )
      .join("") +
    "</tr>";
  w.document.write(
    '<!doctype html><meta charset="utf-8"><title>Âncora</title><style>@page{size:A4 landscape;margin:10mm}body{font:10pt Arial;color:#123c34}table{border-collapse:collapse;width:100%;font-size:8pt}td,th{border:1px solid #bbc8c3;padding:4px;overflow-wrap:anywhere}th{background:#edf4ef;text-align:left}tr{break-inside:avoid}</style><h2>' +
      esc(heading.join(" · ")) +
      "</h2><table><thead>" +
      row(headers, "th") +
      "</thead><tbody>" +
      rows.map((r) => row(r, "td")).join("") +
      (cols ? row(total, "th") : "") +
      "</tbody></table>",
  );
  w.document.close();
  w.focus();
  w.print();
}
function cashDataD() {
  const rows = book.rows
    .filter(matchCash)
    .map((x) => [
      dateBR(day(x.at_time)),
      titleCash(x),
      personCash(x),
      x.details.category,
      statesCash[x.status] || eventsCash[x.op] || kindsCash[x.details.type],
      x.status === "reverse" ? 0 : x.cash / 100,
      ["reverse", "waiting"].includes(x.status) ? 0 : x.pix / 100,
      x.op === "bill" && x.remaining ? x.remaining / 100 : "",
    ]);
  return [
    "Extrato " +
      [criteria.from, criteria.to].filter(Boolean).map(dateBR).join(" a "),
    [
      "Data",
      "Descrição",
      "Pessoa",
      "Categoria",
      "Situação",
      "Dinheiro",
      "Pix",
      "Pendente",
    ],
    rows,
    [5, 6],
  ];
}
function kitchenDataD() {
  const rows = kdata.orders.map((o) => [
    o.num,
    o.buyer || "Avulso",
    o.lines
      .map((l) => l.qty + " × " + l.name + " (" + l.sent + " entregues)")
      .join(" / "),
    o.stage === "cancelled"
      ? "Cancelado"
      : o.stage === "reserved"
        ? "Reserva"
        : "Venda",
    o.cash / 100,
    o.digital / 100,
    o.pending / 100,
  ]);
  for (const f of kdata.menu)
    rows.push([
      "Estoque",
      f.name,
      f.qty + " livres · " + f.gifts + " cortesias · " + f.lost + " perdas",
      "",
      "",
      "",
      "",
    ]);
  return [
    "Cantina · " + dateK(kdata.current.starts),
    ["Pedido", "Nome", "Itens", "Situação", "Dinheiro", "Pix", "Pendente"],
    rows,
    [4, 5, 6],
  ];
}
