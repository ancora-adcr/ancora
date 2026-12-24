"use strict";
const kRoles = ["kitchen", "counter", "shift"],
  hasKitchen = () => kRoles.some(can);
const kit = (title, act, id = "", css = "") =>
  btn(title, "kit-" + act, id, css);
const kr = (r) => admin || model.rights?.[kt]?.includes(r);
const editable = () => kr("counter") && kr("finance") && kr("post");
const kTabs = {
  desk: "Atendimento",
  orders: "Pedidos",
  menu: "Cardápio",
  end: "Fechamento",
};
let kt,
  ks,
  kdata,
  channel,
  watchId,
  tabK,
  serial = 0,
  cart,
  keyK,
  checking = false,
  queued = false;
const availableTeams = () =>
  list("team").filter(
    (m) => admin || model.rights?.[m.id]?.some((r) => kRoles.includes(r)),
  );
function stopKitchen(clear = false) {
  serial++;
  if (channel) db.removeChannel(channel);
  channel = null;
  watchId = null;
  if (clear) {
    for (const key of Object.keys(sessionStorage))
      if (key.startsWith("ancora-cantina:")) sessionStorage.removeItem(key);
    kt = ks = cart = keyK = kdata = tabK = null;
  }
}
function draft() {
  return cart.drafts[cart.active];
}
function saveCart() {
  try {
    sessionStorage.setItem(keyK, JSON.stringify(cart));
  } catch {
    toast("Rascunho apenas em memória.");
  }
}
function restoreCart() {
  const key = "ancora-cantina:" + model.sid + ":" + kt + ":" + ks;
  if (key === keyK) return;
  keyK = key;
  cart = null;
  try {
    cart = JSON.parse(sessionStorage.getItem(keyK));
  } catch {}
  if (!cart) cart = { active: 1, seq: 1, drafts: { 1: { items: {} } } };
}
function startKitchen() {
  const teams = availableTeams();
  if (!teams.length) {
    $("#cantina").innerHTML = admin
      ? btn("Cadastrar ministério", "go", "team", "primary")
      : "Sem ministério disponível";
    return;
  }
  if (!teams.some((m) => m.id === kt)) {
    kt = teams[0].id;
    ks = kdata = null;
  }
  if (!tabK) tabK = kr("counter") ? "desk" : "orders";
  if (kt !== watchId) {
    stopKitchen();
    watchId = kt;
    channel = db
      .channel("cantina-" + kt)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "canteen_ticks",
          filter: "team=eq." + kt,
        },
        () => syncKitchen(),
      )
      .subscribe((s) => {
        if (s === "SUBSCRIBED") syncKitchen();
      });
  }
  $("#cantina").innerHTML =
    '<div class="line"><h2>Cantina</h2>' +
    select("", "kTeam", teams, kt) +
    '</div><small id="kStatus" role="status">Atualizando…</small><div id="kBody"></div>';
  const team = $("[name=kTeam]");
  team.options[0].remove();
  team.setAttribute("aria-label", "Ministério");
  team.onchange = () => {
    kt = team.value;
    ks = kdata = tabK = null;
    startKitchen();
  };
  if (kdata) renderKitchen();
  syncKitchen(true);
}
async function kitchenRpc(op, body) {
  const { data, error } = await db.rpc("cantina", { t: kt, op, body });
  if (error) {
    if (error.message.includes("Sem acesso à cantina")) {
      stopKitchen(true);
      panel.close();
      route = "home";
      draw();
      await load();
    }
    throw Error(
      error.code === "P0001"
        ? error.message
        : "Sem confirmação. Confira a rede e tente de novo.",
    );
  }
  return data;
}
async function syncKitchen(force = false) {
  if (!$("#cantina") || document.hidden) return;
  if (checking) {
    queued = true;
    return;
  }
  checking = true;
  const token = serial;
  try {
    const r = await kitchenRpc("read", {
      shift: ks,
      rev: force ? null : kdata?.rev,
    });
    if (token !== serial || !$("#kBody")) return;
    $("#kStatus").textContent = "";
    if (!r.same) {
      if (
        ks &&
        r.current?.closed &&
        ks === r.current.id &&
        r.shifts[0]?.id !== ks &&
        !kdata?.current?.closed
      ) {
        ks = null;
        queued = true;
        return;
      }
      kdata = r;
      ks = r.current?.id;
      restoreCart();
      for (const [key, d] of Object.entries(cart.drafts)) {
        if (d.pending && ticket(d.request)) {
          delete cart.drafts[key];
          if (key == cart.active) {
            cart.active = Object.keys(cart.drafts)[0] || ++cart.seq;
            cart.drafts[cart.active] ??= { items: {} };
          }
          saveCart();
        }
      }
      renderKitchen();
    }
  } catch (e) {
    if ($("#kStatus"))
      $("#kStatus").textContent = "Sem atualização · " + e.message;
  } finally {
    checking = false;
    if (queued) {
      queued = false;
      syncKitchen(true);
    }
  }
}
setInterval(() => syncKitchen(), 6000);
window.addEventListener("online", () => syncKitchen(true));
window.addEventListener("offline", () => {
  if ($("#kStatus"))
    $("#kStatus").textContent = "Sem rede · rascunhos neste aparelho";
});
document.addEventListener("visibilitychange", () => syncKitchen(true));
const menuItem = (id) => kdata.menu.find((x) => x.id === id);
const ticket = (id) => kdata.orders.find((x) => x.id === id);
const complete = (o) => o.lines.every((l) => l.sent === l.qty);
const ordered = (d) =>
  Object.entries(d.items)
    .filter(([, n]) => n > 0)
    .map(([id, qty]) => ({ id, qty, price: menuItem(id)?.price }));
const sumK = (d) => ordered(d).reduce((s, l) => s + l.qty * l.price, 0);
const dateK = (x) =>
  new Date(x).toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Fortaleza",
  });
function renderKitchen() {
  const z = kdata.current,
    box = $("#kBody");
  if (!box) return;
  const prev = $("#kList")?.scrollTop || 0;
  const tabs = Object.keys(kTabs).filter(
    (k) =>
      (k !== "desk" || (kr("counter") && !z?.closed)) &&
      (k !== "end" || kr("finance")),
  );
  if (!tabs.includes(tabK)) tabK = "orders";
  let html =
    '<div class="line">' +
    (ks
      ? kit(
          esc(dateK(z.starts)) +
            (z.closed ? " · Encerrada" : " · Aberta") +
            icon("chevron-down"),
          "shifts",
        )
      : "") +
    ((!ks || z.closed) && kr("shift")
      ? kit("Abrir cantina", "open", "", "primary")
      : "") +
    "</div>";
  if (!ks) {
    box.innerHTML = html + '<p class="empty">Nenhuma cantina aberta.</p>';
    return;
  }
  html +=
    '<div class="tools ktabs">' +
    tabs.map((k) => kit(kTabs[k], "tab", k, k === tabK ? "on" : "")).join("") +
    "</div>";
  const menu = tabK === "menu",
    desk = tabK === "desk",
    d = draft();
  if (desk && d.pending)
    html +=
      '<small role="status">Aguardando confirmação · confira os pedidos antes de reenviar.</small>';
  if (desk)
    html +=
      '<div class="tools">' +
      Object.entries(cart.drafts)
        .map(([k, v]) =>
          kit(
            "#" +
              k +
              (v.buyer ? " " + esc(v.buyer) : "") +
              " · " +
              price(sumK(v)),
            "draft",
            k,
            k == cart.active ? "on" : "",
          ),
        )
        .join("") +
      kit("+ Pedido", "another") +
      "</div>";
  if (menu && kr("kitchen") && !z.closed)
    html += kit("+ Produto", "product", "", "primary");
  let rows = "";
  if (menu || desk) {
    if (kdata.menu.length > 5)
      html +=
        '<input type="search" id="kSearch" aria-label="Buscar produto" placeholder="Buscar produto">';
    rows = kdata.menu
      .map((f) => {
        const qty = d.items[f.id] || 0;
        const label =
          (f.photo
            ? '<img class="tile" alt="" src="' + esc(f.photo) + '">'
            : "") +
          '<span class="grow"><b>' +
          esc(f.name) +
          "</b><small>" +
          price(f.price) +
          " · " +
          (f.paused ? "Pausado" : f.qty + " livres") +
          "</small></span>";
        if (menu)
          return (
            '<div class="row">' +
            label +
            (kr("kitchen") && !z.closed
              ? kit("+1", "add", f.id) + kit("Ajustar", "adjust", f.id)
              : "") +
            "</div>"
          );
        return (
          '<div class="row">' +
          label +
          (qty ? kit("−", "minus", f.id) + "<b>" + qty + "</b>" : "") +
          (!f.paused && qty < f.qty ? kit("+", "plus", f.id, "primary") : "") +
          "</div>"
        );
      })
      .join("");
  } else if (tabK === "orders") {
    html +=
      '<input type="search" id="kSearch" aria-label="Buscar pedido" placeholder="Nº, pessoa ou produto" autocomplete="off">';
    rows = kdata.orders
      .map((o) =>
        kit(
          '<span class="grow"><b>#' +
            o.num +
            " · " +
            esc(o.buyer || "Avulso") +
            "</b><small>" +
            esc(
              o.lines
                .map((l) => l.qty + " × " + l.name + (l.to ? " · " + l.to : ""))
                .join(", "),
            ) +
            "</small><small>" +
            esc(o.recipients || "") +
            "</small></span><span>" +
            (o.stage === "cancelled"
              ? "Cancelado"
              : complete(o)
                ? "Entregue"
                : o.ready
                  ? "Pronto"
                  : o.stage === "reserved"
                    ? "Reservado"
                    : "Preparar") +
            "<small>" +
            (o.stage === "sold" && kr("finance")
              ? (o.reversed
                  ? "Estornado"
                  : o.held
                    ? "Pix informado"
                    : o.pending
                      ? "Em aberto"
                      : "Pago") + " · "
              : "") +
            price(o.total) +
            "</small></span>",
          "ticket",
          o.id,
          "row",
        ),
      )
      .join("");
  } else {
    const r = z.snapshot || kdata.report;
    rows =
      [
        ["Troco inicial", z.float_amount],
        ["Dinheiro", r.cash],
        ["Pix lançado", r.pix],
        ["Crédito utilizado", r.credit],
        ["Pix informado", r.waiting],
        ["A receber", r.due],
        ["Esperado", r.cash + z.float_amount],
        ["Contado", r.counted],
        ["Diferença", r.difference],
        ["Custos", r.cost],
        ["Doações", r.donation],
      ]
        .filter(([, v]) => v != null)
        .map(
          ([k, v]) =>
            '<div class="row"><span class="grow">' +
            k +
            "</span><b>" +
            price(v) +
            "</b></div>",
        )
        .join("") +
      '<div class="row">A revisar · ' +
      r.review +
      "</div>" +
      kdata.menu
        .map(
          (f) =>
            '<div class="row">' +
            esc(f.name) +
            " · " +
            f.qty +
            " livres · " +
            f.lost +
            " perdas · " +
            f.gifts +
            " cortesias</div>",
        )
        .join("") +
      '<div class="row">' +
      esc(r.note || z.crew || "") +
      "</div>";
  }
  html +=
    '<div id="kList" class="list">' +
    (rows ||
      '<p class="empty">' +
        (tabK === "orders" ? "Nenhum pedido." : "Nenhum produto.") +
        "</p>") +
    "</div>";
  if (desk)
    html +=
      '<div class="tools">' +
      kit("Opções", "draftOptions") +
      kit("Revisar · " + price(sumK(d)), "review", "", "primary") +
      "</div>";
  if (tabK === "end" && kr("finance"))
    html += kit("Excel", "xlsx") + kit("PDF", "pdf");
  if (tabK === "end" && !z.closed && kr("shift"))
    html += kit("Encerrar cantina", "close", "", "primary");
  const before = $("#kSearch"),
    focused = before && document.activeElement === before;
  const text = before?.dataset.shift === ks + tabK ? before.value : "";
  const start = before?.selectionStart;
  box.innerHTML = html;
  const search = $("#kSearch");
  if (search) {
    search.dataset.shift = ks + tabK;
    search.value = text;
    const items = [...$("#kList").querySelectorAll(".row")];
    const none = document.createElement("p");
    none.className = "empty";
    none.textContent = "Nenhum resultado.";
    $("#kList").append(none);
    const records = items.map((el) => {
      if (menu || desk) return [el, el.textContent];
      const o = ticket(el.dataset.id);
      const p = find(o.payer);
      return [
        el,
        [
          el.textContent,
          o.buyer,
          o.recipients,
          p?.name,
          personInfo(p),
          ...o.lines.flatMap((l) => [l.name, l.to]),
        ].join(" "),
      ];
    });
    search.oninput = () => {
      const hits = records
        .filter(([, content]) =>
          Number.isFinite(personRank(content, search.value)),
        )
        .map(([el]) => el);
      pageNodes($("#kList"), items, hits, "k-" + tabK, [ks, search.value]);
      none.hidden = !items.length || !!hits.length;
    };
    search.oninput();
    if (focused) {
      search.focus({ preventScroll: true });
      search.setSelectionRange(start, start);
    }
  }
  $("#kList").scrollTop = prev;
  icons();
}
function kForm(title, html, label, op, collect, after) {
  const request = crypto.randomUUID(),
    shift = ks,
    team = kt;
  modal(title, html, label, async (f) => {
    const data = await collect(f);
    if (shift !== ks || team !== kt) throw Error("Confira a edição.");
    const draftSent = data.request ? draft() : null;
    if (draftSent) {
      draftSent.pending = true;
      saveCart();
    }
    try {
      await kitchenRpc(typeof op === "function" ? op(f) : op, {
        shift,
        ...data,
        request: data.request || request,
      });
    } catch (e) {
      if (draftSent && keyK && !e.message.startsWith("Sem confirmação")) {
        draftSent.pending = false;
        saveCart();
      }
      throw e;
    }
    if (kt !== team) return;
    panel.close();
    if (!draftSent || draftSent === draft()) after?.();
    await syncKitchen(true);
    toast("Registro salvo.");
  });
}
const kQty = (cap, key, v, min = 0) =>
  input(cap, key, v, 'type="number" min="' + min + '" max="99999" required');
function kProduct(f) {
  kForm(
    f ? "Editar produto" : "Novo produto",
    input("Nome", "name", f?.name, 'required maxlength="65"') +
      money("Preço", "price", f?.price, true) +
      (f ? "" : kQty("Quantidade", "qty", 0)) +
      input("Foto opcional", "photo", "", 'type="file" accept="image/*"'),
    "Salvar",
    "product",
    async (form) => ({
      id: f?.id,
      rev: f?.rev,
      name: form.get("name"),
      price: cents(form.get("price")),
      qty: form.get("qty"),
      photo: await imageData(form.get("photo")),
    }),
  );
}
function kPerson() {
  return list("person")
    .filter((p) => associated(p, kt))
    .map((p) => ({
      id: p.id,
      name: displayPerson(p) + (p.data.nick ? " · " + p.data.nick : ""),
    }));
}
function finishDraft() {
  delete cart.drafts[cart.active];
  cart.active = Object.keys(cart.drafts)[0] || ++cart.seq;
  cart.drafts[cart.active] ??= { items: {} };
  saveCart();
}
function checkout(o, fiado = false) {
  const d = o || draft(),
    lines = o ? o.lines : ordered(d);
  if (!lines.length) return toast("Escolha um produto.");
  const modes = fiado
    ? { fiado: "Fiado" }
    : {
        ...(!o ? { reserve: "Reservar" } : {}),
        ...(editable()
          ? { cash: "Dinheiro", pix: "Pix informado", fiado: "Fiado" }
          : {}),
      };
  const people = kPerson();
  kForm(
    "Pedido · " + price(o ? o.total : sumK(d)),
    '<details class="lines55"><summary>Itens do pedido · ' +
      lines.reduce((n, l) => n + l.qty, 0) +
      "</summary>" +
      lines
        .map(
          (l) =>
            "<small>" +
            l.qty +
            " × " +
            esc(l.name || menuItem(l.id).name) +
            "</small>",
        )
        .join("") +
      "</details>" +
      (fiado
        ? ""
        : input("Solicitante", "buyer", d.buyer, 'maxlength="120"') +
          input("Para quem", "recipients", d.recipients, 'maxlength="240"') +
          (o
            ? ""
            : "<details><summary>Destinatários por item</summary>" +
              lines
                .map((l) =>
                  input(
                    esc(menuItem(l.id).name),
                    "to" + l.id,
                    d["to" + l.id],
                    'maxlength="100"',
                  ),
                )
                .join("") +
              "</details>")) +
      select(
        "Forma",
        "method",
        opts(modes),
        fiado ? "fiado" : d.method || Object.keys(modes)[0],
        "Selecione",
        true,
      ) +
      select("Responsável financeiro", "payer", people, d.payer, "Avulso") +
      (o
        ? ""
        : "<details><summary>Ficha em papel</summary>" +
          input("Número", "paper", d.paper, 'type="number" min="1"') +
          "</details>"),
    "Confirmar",
    (f) =>
      fiado ? "fiado" : f.get("method") === "reserve" ? "reserve" : "sale",
    (f) => {
      const values = Object.fromEntries(f);

      if (values.method === "fiado" && !values.payer)
        throw Error("Selecione o responsável pelo fiado.");
      return {
        ...values,
        id: o?.id,
        rev: o?.rev,
        lines: o
          ? undefined
          : lines.map((l) => ({ ...l, to: f.get("to" + l.id) })),
        request: o ? undefined : d.request,
      };
    },
    () => {
      if (!o) finishDraft();
      tabK = "orders";
    },
  );
  const form = $("#panel form");
  for (const name of ["payer", "method"]) {
    const field = form.elements[name].closest("label");
    form.querySelector(".stack").prepend(field);
  }
  for (const field of form.querySelectorAll(
    "input[name=buyer],input[name=recipients],input[name^=to]",
  ))
    suggestNames(field, field.name !== "buyer");
  if (!o) {
    d.request ??= crypto.randomUUID();
    saveCart();
    form.oninput = () => {
      for (const k of [
        "buyer",
        "recipients",
        "method",
        "payer",
        "paper",
        ...lines.map((l) => "to" + l.id),
      ])
        d[k] = form.elements[k].value;
      saveCart();
    };
  }
}
function ticketDialog(o) {
  const active = !kdata.current.closed && o.stage !== "cancelled";
  let html =
    "<b>" +
    esc(o.buyer || "Avulso") +
    " · " +
    price(o.total) +
    "</b><small>" +
    esc(o.recipients || "") +
    "</small>" +
    '<div class="ticket55">' +
    o.lines
      .map(
        (l) =>
          "<div>" +
          esc(l.name) +
          (l.to ? " · " + esc(l.to) : "") +
          " · " +
          l.sent +
          " de " +
          l.qty +
          " entregues</div>",
      )
      .join("") +
    "</div>" +
    (o.paper ? "<small>Ficha " + o.paper + "</small>" : "");
  if (o.payer)
    html += "<small>Responsável · " + esc(label(o.payer)) + "</small>";
  if (o.stage !== "cancelled" && kr("counter"))
    html += kit("Revisar nomes", "identify", o.id);
  if (active) {
    if (o.stage === "reserved" && editable())
      html += kit("Confirmar venda", "sale", o.id, "primary");
    if (kr("kitchen") && !complete(o)) {
      if (!o.ready) html += kit("Marcar pronto", "ready", o.id);
      if (o.stage === "sold")
        html += kit("Entregar", "deliver", o.id, "primary");
    }
    if (o.held && o.method === "pix" && editable() && kr("reverse"))
      html += kit("Trocar por fiado", "fiado", o.id);
    if (
      kr("counter") &&
      !o.lines.some((l) => l.sent) &&
      (o.stage === "reserved" || kr("reverse"))
    )
      html += kit("Cancelar pedido", "cancel", o.id, "loss");
  }
  if (o.stage === "sold" && o.bill && kr("finance"))
    html += kit(
      "Ver no caixa",
      "cash",
      o.held && o.payment ? o.payment : o.bill,
    );
  modal("Pedido #" + o.num, html);
  pin('<div class="compactActions" id="ticketActions"></div>');
  panel
    .querySelectorAll(
      ".stack [data-act=kit-ready],.stack [data-act=kit-sale],.stack [data-act=kit-deliver]",
    )
    .forEach((b) => $("#ticketActions").append(b));
}
async function kitchenAction(act, id) {
  if (!kdata) return;
  const d = draft(),
    f = menuItem(id),
    o = ticket(id),
    z = kdata.current;
  const ref = { id, rev: o?.rev ?? f?.rev };
  if (d.pending && ["minus", "plus", "join", "split"].includes(act))
    return toast("Confira o pedido pendente.");
  if (act === "join" && cart.drafts[id].pending)
    return toast("Confira o pedido pendente.");
  switch (act) {
    case "pdf":
    case "xlsx":
      if (kr("finance")) return reportD(act, null, "kitchen");
      return;
    case "open": {
      const date = new Date(Date.now() - 10800000).toISOString().slice(0, 16);
      return kForm(
        "Abrir cantina",
        input("Início", "starts", date, 'type="datetime-local" required') +
          input("Equipe", "crew") +
          money("Troco inicial", "float", 0, true) +
          (ks ? check("Reutilizar cardápio", "copy", "yes", true) : ""),
        "Abrir",
        "open",
        (v) => ({
          shift: v.has("copy") ? ks : null,
          starts: v.get("starts") + "-03:00",
          crew: v.get("crew"),
          float: cents(v.get("float")),
        }),
        () => {
          ks = null;
          tabK = "menu";
        },
      );
    }
    case "shifts":
      return modal(
        "Edições",
        (kr("counter") ? launchBtn("Ficha em papel", "paper") : "") +
          shifts55() +
          "<small>" +
          esc(z.crew || "") +
          "</small>",
      );
    case "choose":
      panel.close();
      serial++;
      ks = id;
      kdata = null;
      return startKitchen();
    case "tab":
      tabK = id;
      break;
    case "product":
      return kProduct(f);
    case "adjust":
      return modal(
        f.name + " · " + f.qty + " livres",
        kit("Editar produto", "product", id) +
          kit("Repor", "stock-add", id) +
          kit("Recontar livres", "stock-count", id) +
          kit("Perda", "stock-loss", id) +
          kit("Cortesia", "stock-gift", id) +
          kit(f.paused ? "Retomar vendas" : "Pausar vendas", "pause", id),
      );
    case "stock-add":
    case "stock-count":
    case "stock-loss":
    case "stock-gift":
      return kForm(
        f.name + " · " + f.qty + " livres",
        kQty(
          {
            "stock-add": "Repor",
            "stock-count": "Nova quantidade livre",
            "stock-loss": "Perdas",
            "stock-gift": "Cortesias",
          }[act],
          "qty",
          act === "stock-count" ? f.qty : 1,
          act === "stock-count" ? 0 : 1,
        ) + input("Observação", "note"),
        "Confirmar",
        act.slice(6),
        (v) => ({ ...ref, ...Object.fromEntries(v) }),
      );
    case "add":
    case "pause":
    case "ready": {
      busy = true;
      try {
        await kitchenRpc(act, {
          ...ref,
          shift: ks,
          qty: 1,
          request: crypto.randomUUID(),
        });
        panel.close();
        await syncKitchen(true);
      } finally {
        busy = false;
      }
      return;
    }
    case "plus":
    case "minus":
      d.items[id] = Math.max(0, (d.items[id] || 0) + (act === "plus" ? 1 : -1));
      break;
    case "draft":
      cart.active = id;
      break;
    case "another":
      cart.active = ++cart.seq;
      cart.drafts[cart.active] = { items: {} };
      break;
    case "draftOptions":
      return modal(
        "Pedido #" + cart.active,
        kit("Dividir pedido", "split") +
          Object.keys(cart.drafts)
            .filter((k) => k != cart.active)
            .map((k) => kit("Juntar com #" + k, "join", k))
            .join("") +
          kit("Descartar rascunho", "discard", "", "loss"),
      );
    case "discard": {
      const old = cart.active,
        scope = keyK;
      finishDraft();
      panel.close();
      toast("Rascunho removido.", () => {
        if (keyK === scope && cart) {
          cart.drafts[old] = d;
          cart.active = old;
          saveCart();
          renderKitchen();
        }
      });
      break;
    }
    case "split":
      return modal(
        "Mover para novo pedido",
        ordered(d)
          .map((l) => kQty(esc(menuItem(l.id).name) + " · " + l.qty, l.id, 0))
          .join(""),
        "Separar",
        (v) => {
          const moved = Object.fromEntries(
            [...v].map(([k, n]) => [k, Number(n)]),
          );
          if (
            !Object.values(moved).some(Boolean) ||
            Object.keys(moved).some((k) => moved[k] > d.items[k])
          )
            throw Error("Confira as quantidades.");
          for (const k in moved) d.items[k] -= moved[k];
          cart.drafts[++cart.seq] = {
            items: moved,
            buyer: d.buyer,
            payer: d.payer,
          };
          panel.close();
          saveCart();
          renderKitchen();
        },
      );
    case "join": {
      const other = cart.drafts[id];
      for (const k in other.items)
        d.items[k] = (d.items[k] || 0) + other.items[k];
      d.recipients = [d.recipients, other.buyer, other.recipients]
        .filter(Boolean)
        .join(", ");
      delete cart.drafts[id];
      panel.close();
      break;
    }
    case "review":
      return checkout();
    case "ticket":
      return ticketDialog(o);
    case "sale":
    case "fiado":
      return checkout(o, act === "fiado");
    case "identify":
      return kForm(
        "Revisar nomes",
        input("Solicitante", "buyer", o.buyer, "required") +
          input("Para quem", "recipients", o.recipients),
        "Salvar",
        "identify",
        (v) => ({ ...ref, ...Object.fromEntries(v) }),
      );
    case "cancel":
      return kForm(
        "Cancelar pedido #" + o.num,
        input("Motivo", "reason", "", "required"),
        "Cancelar pedido",
        "cancel",
        (v) => ({ ...ref, reason: v.get("reason") }),
      );
    case "deliver":
      return kForm(
        "Entregar · #" + o.num,
        o.lines
          .filter((l) => l.sent < l.qty)
          .map((l) => kQty(esc(l.name), l.id, l.qty - l.sent))
          .join(""),
        "Confirmar entrega",
        "deliver",
        (v) => ({ ...ref, send: Object.fromEntries(v) }),
      );
    case "cash": {
      const team = kt;
      panel.close();
      resetCash();
      teamId = team;
      route = "cash";
      draw();
      await refreshCash();
      if (route === "cash" && book && getEntry(id)) detailsCash(getEntry(id));
      return;
    }
    case "close": {
      const rev = kdata.rev;
      return kForm(
        "Encerrar cantina",
        "<b>Esperado · " +
          price(z.float_amount + kdata.report.cash) +
          "</b>" +
          money("Dinheiro contado", "counted", "", true) +
          money("Custos registrados", "cost", 0) +
          money("Doações registradas", "donation", 0) +
          input("Observação", "note"),
        "Encerrar",
        "close",
        (v) => ({
          rev,
          counted: cents(v.get("counted")),
          cost: cents(v.get("cost")),
          donation: cents(v.get("donation")),
          note: v.get("note"),
        }),
      );
    }
  }
  saveCart();
  renderKitchen();
}
