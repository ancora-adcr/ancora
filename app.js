"use strict";
const $ = (s) => document.querySelector(s),
  root = $("#root"),
  panel = $("#panel"),
  notice = $("#notice");
const callback = new URLSearchParams(location.hash.slice(1));
let settingPassword =
  callback.has("access_token") &&
  ["signup", "recovery", "magiclink", "invite"].includes(callback.get("type"));
const expiredLink = callback.has("error");
callback.delete("access_token");
callback.delete("refresh_token");
const sessionStore = {
  getItem: (k) => sessionStorage.getItem(k) ?? localStorage.getItem(k),
  setItem(k, v) {
    if (sessionStorage.getItem("ancora-tab") === "1")
      sessionStorage.setItem(k, v);
    else localStorage.setItem(k, v);
  },
  removeItem(k) {
    sessionStorage.removeItem(k);
    localStorage.removeItem(k);
  },
};
const db = window.supabase?.createClient(
  "https://lhsljganbqnerohqicpa.supabase.co",
  "sb_publishable_O3QN6ijHM_i9jnXglbxffQ_Lc_ik0VT",
  { auth: { storage: sessionStore } },
);
const logo = $("[rel=icon]").href,
  esc = (x) =>
    String(x ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
const icon = (i) => '<i data-lucide="' + i + '"></i>',
  icons = () => window.lucide?.createIcons();
const kinds = {
  person: ["Pessoas", "Pessoa", "users"],
  team: ["Ministérios", "Ministério", "church"],
  role: ["Funções", "Função", "briefcase-business"],
  bond: ["Vínculos", "Vínculo", "tag"],
  account: ["Contas", "Conta", "key-round"],
  events: ["Atividade", "", "history"],
  sessions: ["Sessões", "", "monitor"],
};
const rules = {
  collect: "Cobranças e contatos",
  dues: "Gerar mensalidades",
  waive: "Autorizar isenções",
  campaign: "Gerir campanhas",
  kitchen: "Cardápio, preparo e entrega",
  counter: "Atender e reservar",
  shift: "Abrir e encerrar cantina",
  finance: "Ver caixa",
  post: "Lançar e receber",
  attach: "Acessar comprovantes",
  verify: "Conferir Pix",
  reverse: "Estornar",
  close: "Fechar caixa",
  reopen: "Reabrir caixa",
  credit: "Autorizar crédito",
  view: "Ver pessoas",
  create: "Cadastrar pessoas",
  edit: "Editar pessoas",
  manage: "Autorizar operadores",
};
const actions = {
  login: "Entrada",
  revoke: "Sessão encerrada",
  create: "Cadastro",
  edit: "Edição",
  correct_membership: "Correção de participação",
  trash: "Exclusão",
  archived: "Arquivamento",
  active: "Restauração",
};
let model,
  admin,
  route = "home",
  filters = {},
  timer,
  busy = false,
  epoch = 0,
  changes,
  activeTab = false;
const list = (k) =>
    model.items.filter((o) => o.kind === k && o.state === "active"),
  find = (id) => model.items.find((o) => o.id === id),
  label = (id) => displayPerson(find(id)) || "—";
let nameIndex;
function displayPerson(o, compact = false) {
  if (o?.kind !== "person") return o?.name;
  const rows = model.items;
  const brief = (p) => p.data.nick || p.name.split(/\s+/).slice(0, 2).join(" ");
  if (nameIndex?.rows !== rows || nameIndex.size !== rows.length) {
    const groups = new Map(),
      roles = new Map();
    for (const p of rows) {
      if (p.kind === "account" && p.state === "active") {
        const names = (p.data.assignments || [])
          .map((g) => find(g.role)?.name)
          .filter(Boolean);
        roles.set(p.data.person, [
          ...(roles.get(p.data.person) || []),
          ...names,
        ]);
      }
      if (p.kind !== "person") continue;
      for (const key of new Set([soft(p.name), soft(brief(p))])) {
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(p);
      }
    }
    nameIndex = { rows, size: rows.length, groups, roles };
  }
  const title = find(o.data.bond)?.data.prefix;
  const group = nameIndex.groups.get(soft(o.name)) || [];
  const same = group.filter((p) => soft(p.name) === soft(o.name));
  const collision =
    same.length > 1 || nameIndex.groups.get(soft(brief(o)))?.length > 1;
  const name = compact && !collision ? brief(o) : o.name;
  const text = [title, name].filter(Boolean).join(" ");
  if (same.length < 2) return text;
  const details = (p) =>
    [
      p.data.distinction,
      p.data.nick,
      find(p.data.bond)?.data.prefix ? null : find(p.data.bond)?.name,
      ...(p.data.teams || []).map((t) => find(t)?.name),
      ...(nameIndex.roles.get(p.id) || []),
    ].filter((x) => x && norm(x) !== norm(p.name));
  const hints = details(o);
  let peers = same.filter(
    (p) =>
      p.id !== o.id && norm(find(p.data.bond)?.data.prefix) === norm(title),
  );
  if (!peers.length && title) return text;
  for (const hint of hints)
    if (peers.every((p) => !details(p).some((x) => norm(x) === norm(hint))))
      return text + " · " + hint;
  let n = 4;
  while (
    n < o.id.length &&
    same.some((p) => p.id !== o.id && p.id.slice(0, n) === o.id.slice(0, n))
  )
    n++;
  return text + " · #" + o.id.slice(0, n).toUpperCase();
}
const short = (o) => displayPerson(o, true);
const associated = (o, t) =>
  o.data.teams?.includes(t) || o.data.financial?.includes(t);
function phones(o) {
  return (
    o?.data.contacts ?? (o?.data.contact ? [{ phone: o.data.contact }] : [])
  );
}
function phoneSummary(o) {
  return phones(o)
    .map((c) =>
      [
        c.phone,
        c.whatsapp ? "WhatsApp" : "",
        find(c.owner)?.name || c.holder,
        c.relation,
        c.note,
      ]
        .filter(Boolean)
        .map(esc)
        .join(" · "),
    )
    .join("<br>");
}
function phoneRow(c = {}, id) {
  const third = !!(c.third || c.owner || c.holder);
  return (
    '<fieldset class="phoneRow"><details name="phones55" ' +
    (!c.phone ? "open" : "") +
    "><summary>" +
    esc(c.phone || "Novo telefone") +
    (c.primary ? " · Principal" : "") +
    "</summary>" +
    input("Telefone", "phone", c.phone, 'type="tel" maxlength="40"') +
    '<div class="line"><label class="check"><input type="radio" name="mainPhone" ' +
    (c.primary ? "checked" : "") +
    ">Principal</label>" +
    check("WhatsApp", "whatsapp", "1", c.whatsapp) +
    "</div>" +
    check("Telefone de outra pessoa", "third", "1", third) +
    '<div class="stack holderFields" ' +
    (third ? "" : "hidden") +
    ">" +
    select(
      "Titular cadastrado",
      "owner",
      list("person").filter((p) => p.id !== id),
      c.owner,
      "Informar nome",
    ) +
    input("Nome do titular", "holder", c.holder) +
    input("Parentesco ou relação", "relation", c.relation) +
    "</div>" +
    input("Observação do contato", "phoneNote", c.note) +
    '<button type="button" class="dropPhone">Remover telefone</button></details></fieldset>'
  );
}
function wirePhones(id) {
  const box = $("#phones");
  function sync(row) {
    const field = (n) => row.querySelector('[name="' + n + '"]');
    row.querySelector(".holderFields").hidden = !field("third").checked;
    field("holder").closest("label").hidden = !!field("owner").value;
  }
  box.querySelectorAll(".phoneRow").forEach(sync);
  box.onchange = (e) => {
    sync(e.target.closest("fieldset"));
    box
      .querySelectorAll(".phoneRow")
      .forEach(
        (row) =>
          (row.querySelector("summary").textContent =
            (row.querySelector("[name=phone]").value || "Novo telefone") +
            (row.querySelector("[name=mainPhone]").checked
              ? " · Principal"
              : "")),
      );
  };
  box.onclick = (e) => {
    if (e.target.closest(".dropPhone")) {
      const row = e.target.closest("fieldset"),
        next = row.nextSibling,
        primary = row.querySelector("[name=mainPhone]").checked;
      row.remove();
      const undo = document.createElement("button");
      undo.type = "button";
      undo.textContent = "Desfazer remoção";
      box.after(undo);
      undo.onclick = () => {
        box.insertBefore(row, next?.parentNode === box ? next : null);
        if (primary) row.querySelector("[name=mainPhone]").checked = true;
        undo.remove();
      };
      setTimeout(() => undo.remove(), 15000);
      if (!box.querySelector(":checked[name=mainPhone]")) {
        const first = box.querySelector("[name=mainPhone]");
        if (first) first.checked = true;
      }
    }
  };
  $("#morePhones").onclick = () => {
    box.insertAdjacentHTML(
      "beforeend",
      phoneRow({ primary: !box.children.length }, id),
    );
    box.lastElementChild.querySelector("details").open = true;
    box.lastElementChild.querySelector("input").focus();
  };
}
function readPhones() {
  const rows = [];
  for (const row of document.querySelectorAll("#phones .phoneRow")) {
    const field = (n) => row.querySelector('[name="' + n + '"]'),
      val = (n) => field(n).value.trim();
    const third = field("third").checked,
      owner = third ? val("owner") : "",
      holder = third ? find(owner)?.name || val("holder") : "";
    if (
      !val("phone") &&
      !third &&
      !val("phoneNote") &&
      !field("whatsapp").checked
    )
      continue;
    if (!val("phone") || (third && !holder))
      throw Error("Confira o telefone e o titular.");
    rows.push({
      phone: val("phone"),
      primary: field("mainPhone").checked,
      third,
      owner,
      holder,
      relation: third ? val("relation") : "",
      whatsapp: field("whatsapp").checked,
      note: val("phoneNote"),
    });
  }
  return rows.sort((a, b) => Number(b.primary) - Number(a.primary));
}
const can = (r) =>
  admin || Object.values(model.rights || {}).some((v) => v.includes(r));
const btn = (text, act, id = "", cls = "") =>
  '<button type="button" class="' +
  cls +
  '" data-act="' +
  act +
  '" data-id="' +
  esc(id) +
  '">' +
  text +
  "</button>";
function toast(msg, undo) {
  clearTimeout(timer);
  notice.hidden = false;
  notice.innerHTML = esc(msg) + (undo ? "<button>Desfazer</button>" : "");
  if (undo)
    notice.querySelector("button").onclick = () => {
      notice.hidden = true;
      undo();
    };
  timer = setTimeout(() => (notice.hidden = true), undo ? 15000 : 3500);
}
function login(msg = "") {
  recentPeople.clear();
  pageStates.clear();
  nameIndex = null;
  clearCollections();
  stopKitchen(true);
  resetCash();
  epoch++;
  model = null;
  activeTab = false;
  panel.close();
  panel.innerHTML = "";
  notice.hidden = true;
  route = "home";
  filters = {};
  root.replaceChildren($("#entry").content.cloneNode(true));
  $(".logo").src = logo;
  icons();
  const form = $("#login"),
    f = $("#feedback"),
    pass = $("#password"),
    submit = form.querySelector(".primary"),
    first = $("#first"),
    forgot = $("#forgot");
  let mode;
  function show(next) {
    mode = next;
    const entering = mode === "login",
      setup = mode === "setup";
    f.textContent = "";
    form.querySelector("h2").textContent = {
      login: "Entrar no Âncora",
      setup: "Definir senha",
      first: "Primeiro acesso",
      forgot: "Recuperar senha",
    }[mode];
    submit.textContent = entering
      ? "Entrar"
      : setup
        ? "Salvar e entrar"
        : "Enviar link";
    first.textContent = entering ? "Primeiro acesso" : "Voltar";
    forgot.hidden = !entering;
    $("#rememberLabel").hidden = !entering;
    $("#mailLabel").hidden = form.email.disabled = setup;
    $("#passBox").hidden =
      $("#passLabel").hidden =
      pass.disabled =
        !entering && !setup;
    $("#passLabel").textContent = setup ? "Nova senha" : "Senha";
    pass.autocomplete = setup ? "new-password" : "current-password";
    pass.minLength = setup ? 8 : 1;
    pass.placeholder = setup ? "Mínimo de 8 caracteres" : "";
    pass.value = "";
    reveal(false);
  }
  function reveal(visible) {
    pass.type = visible ? "text" : "password";
    $("#reveal").setAttribute(
      "aria-label",
      visible ? "Ocultar senha" : "Mostrar senha",
    );
    $("#reveal").innerHTML = icon(visible ? "eye-off" : "eye");
    icons();
  }
  $("#reveal").onclick = () => reveal(pass.type === "password");
  first.onclick = async () => {
    if (mode === "setup") {
      await db.auth.signOut({ scope: "local" });
      settingPassword = false;
    }
    show(mode === "login" ? "first" : "login");
  };
  forgot.onclick = () => show("forgot");
  show(settingPassword ? "setup" : "login");
  f.textContent = msg;
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (submit.disabled || !db) return;
    const email = form.email.value.trim(),
      password = pass.value;
    const redirectTo = location.origin + location.pathname;
    submit.disabled = first.disabled = forgot.disabled = true;
    f.className = "";
    f.textContent = "Aguarde…";
    try {
      if (mode === "login") {
        if ($("#remember").checked) sessionStorage.removeItem("ancora-tab");
        else sessionStorage.setItem("ancora-tab", "1");
        const { error } = await db.auth.signInWithPassword({ email, password });
        if (error) throw error;
        pass.value = "";
      } else if (mode === "setup") {
        const { error } = await db.auth.updateUser({ password });
        if (error) throw error;
        pass.value = "";
        settingPassword = false;
        await load(true);
      } else {
        const { error } =
          mode === "first"
            ? await db.auth.signInWithOtp({
                email,
                options: { emailRedirectTo: redirectTo },
              })
            : await db.auth.resetPasswordForEmail(email, { redirectTo });
        if (error) throw error;
        f.textContent = "Confira seu e-mail para definir a senha.";
      }
    } catch (err) {
      f.className = "error";
      f.textContent =
        err.status === 429
          ? "Aguarde um pouco e tente novamente."
          : err.code === "invalid_credentials"
            ? "E-mail ou senha incorretos."
            : err.code === "email_not_confirmed"
              ? "Confirme o e-mail em Primeiro acesso."
              : mode === "setup"
                ? "Não foi possível salvar. Tente outra senha ou solicite um novo link."
                : "Não foi possível continuar. Tente novamente.";
    } finally {
      submit.disabled = first.disabled = forgot.disabled = false;
    }
  };
}
async function rpc(op, body = {}) {
  const { data, error } = await db.rpc("ancora", { op, body });
  if (error) {
    if (
      /Acesso não autorizado|Sessão encerrada|JWT expired/.test(error.message)
    ) {
      login("Acesso indisponível. Consulte a administração.");
      await db.auth.signOut({ scope: "local" });
    }
    throw Error(
      error.code === "P0001"
        ? error.message
        : "Falha na conexão. Atualize antes de tentar novamente.",
    );
  }
  return data;
}
async function load(first = false) {
  const token = ++epoch;
  try {
    let next = await rpc(first ? "hello" : "load", {
      device: navigator.userAgent.slice(-100),
    });
    if (token !== epoch) return;
    const same = model && JSON.stringify(next) === JSON.stringify(model);
    if (same && !first && !busy) return;
    const changed =
      model &&
      (JSON.stringify(next.me) !== JSON.stringify(model.me) ||
        JSON.stringify(next.rights) !== JSON.stringify(model.rights));
    if (changed) {
      clearCollections();
      stopKitchen(true);
      panel.close();
      panel.innerHTML = "";
      route = "home";
      filters = {};
    }
    model = next;
    admin = model.me.data.admin;
    activeTab = true;
    if (!panel.open) draw();
  } catch (err) {
    if (token === epoch) {
      if (first) login(err.message);
      else toast(err.message);
    }
  }
}
const nav = (id, name, i) =>
  btn(icon(i) + name, "go", id, id === route ? "on" : "");
function draw() {
  let mine = find(model.me.data.person),
    canManage = can("manage");
  if (
    !admin &&
    ![
      "home",
      ...(hasKitchen() ? ["cantina"] : []),
      "person",
      ...(can("finance") ? ["cash"] : []),
      ...(can("collect") ? ["collect"] : []),
      ...(canManage ? ["account"] : []),
    ].includes(route)
  )
    route = "home";
  let heads = Object.keys(kinds).filter(
    (k) =>
      admin ||
      (k === "person" && can("view")) ||
      (k === "account" && canManage),
  );
  let main = "";
  if (route !== "cantina") stopKitchen();
  if (route === "collect") main = '<section id="collect"></section>';
  else if (route === "cantina") main = '<section id="cantina"></section>';
  else if (route === "cash") main = ' <section id="cash"></section>';
  else if (route === "home" || route === "settings") {
    const home = route === "home";
    main =
      "<h2>" +
      (home ? "Olá, " + esc(mine ? short(mine) : "") : "Administração") +
      "</h2><p>" +
      (home
        ? (admin ? "Administrador" : "Operador") + " · ADCR Geisel"
        : "Cadastros e controle de acesso") +
      "</p>";
    if (!home && admin) main += launchBtn("Abertura do caixa", "open");
    if (home)
      main +=
        '<div class="cards">' +
        heads
          .filter(
            (k) =>
              ["team", "person", "account"].includes(k) &&
              (k !== "account" || admin),
          )
          .map((k) =>
            btn(
              icon(kinds[k][2]) + "<b>" + list(k).length + "</b>" + kinds[k][0],
              "go",
              k,
            ),
          )
          .join("") +
        "</div>";
    if (home)
      main +=
        '<div id="stats"></div>' +
        (can("collect")
          ? admin
            ? btn(icon("settings-2") + " Gestão", "go", "settings")
            : canManage
              ? btn("Contas", "go", "account")
              : ""
          : "");
    main +=
      '<div class="list" style="max-height:none;margin-top:16px">' +
      heads
        .filter(
          (k) =>
            !home ||
            ["person", "team", admin ? "events" : "account"].includes(k),
        )
        .map((k) =>
          btn(
            icon(kinds[k][2]) +
              '<span class="grow">' +
              kinds[k][0] +
              "</span>" +
              icon("chevron-right"),
            "go",
            k,
            "row",
          ),
        )
        .join("") +
      (heads.length ? "" : '<p class="empty">Nenhuma função liberada.</p>') +
      "</div>";
  } else {
    let newOK =
      route === "person"
        ? can("create")
        : route === "account"
          ? canManage
          : admin && !!kinds[route][1];
    main =
      '<div class="line"><h2>' +
      kinds[route][0] +
      "</h2>" +
      (newOK ? btn(icon("plus") + "Adicionar", "new", "", "primary") : "") +
      '</div><div class="pair filters"><div class="field">' +
      icon("search") +
      '<input id="q" type="search" aria-label="Pesquisar" placeholder="Pesquisar" value="' +
      esc(filters.q) +
      '"></div>' +
      ((admin || route === "person") && kinds[route][1]
        ? btn(
            icon("sliders-horizontal") + "Filtros",
            "filter",
            "",
            Object.keys(filters).some((k) => k !== "q" && filters[k])
              ? "on"
              : "",
          )
        : "") +
      '</div><div class="list" id="rows"></div>';
  }
  root.innerHTML =
    '<div class="shell"><header><div class="brand"><img class="logo" alt=""> <div>Âncora<small>ADCR GEISEL</small></div></div>' +
    (route !== "home" && can("collect")
      ? admin
        ? btn("Gestão", "go", "settings")
        : canManage
          ? btn("Contas", "go", "account")
          : ""
      : "") +
    btn(icon("log-out") + " Sair", "out") +
    "</header>" +
    main +
    '<footer class="version">V 5.08</footer><nav>' +
    nav("home", "Início", "house") +
    (hasKitchen() ? nav("cantina", "Cantina", "utensils") : "") +
    (can("finance") ? nav("cash", "Caixa", "wallet") : "") +
    (can("view") ? nav("person", "Pessoas", "users") : "") +
    (can("collect")
      ? nav("collect", "Cobranças", "calendar-days")
      : admin
        ? nav("settings", "Gestão", "settings-2")
        : canManage
          ? nav("account", "Contas", "key-round")
          : "") +
    "</nav></div>";
  $(".logo").src = logo;
  if (route === "cantina") startKitchen();
  if (route === "cash") showCash();
  if (route === "collect") startCollections();
  if (route === "home") homeStats();
  if ($("#q")) {
    $("#q").oninput = (e) => {
      filters.q = e.target.value;
      rows();
    };
    rows();
  }
  icons();
}
const norm = (x) =>
    String(x || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim(),
  soft = (x) =>
    norm(x)
      .replaceAll("h", "")
      .replace(/(.)\1+/g, "$1");
function rows() {
  const q = norm(filters.q),
    box = $("#rows");
  if (["events", "sessions"].includes(route)) {
    const activity = (model[route] || [])
      .map((x) => {
        let title = x.action
          ? (actions[x.action] ||
              (x.action.startsWith("Caixa · ")
                ? "Caixa · " +
                  ({ bill: "Conta", move: "Movimento", ...eventsCash }[
                    x.action.slice(8)
                  ] || "Registro")
                : x.action)) +
            " · " +
            (x.name || "")
          : label(x.account);
        let desc =
          x.email || (x.sid === model.sid ? "Este aparelho · " : "") + x.device;
        return norm(title + desc).includes(q)
          ? '<div class="row"><span class="grow">' +
              esc(title) +
              "<small>" +
              esc(desc) +
              "</small><small>" +
              new Date(x.happened || x.seen).toLocaleString("pt-BR") +
              "</small></span>" +
              (x.sid
                ? x.revoked
                  ? "Encerrada"
                  : btn("Encerrar", "revoke", x.sid)
                : "") +
              "</div>"
          : "";
      })
      .filter(Boolean);
    box.innerHTML =
      pageOf(box, activity, route, q, rows).join("") ||
      '<p class="empty">Sem registros.</p>';
    return;
  }
  let arr = model.items
    .filter((o) => o.kind === route && o.state === (filters.state || "active"))
    .map((o) => {
      let d = o.data,
        ac = list("account").filter((a) => a.data.person === o.id),
        roles = ac.flatMap((a) => a.data.assignments.map((g) => g.role));
      let sub = {
        person: [
          label(d.bond),
          ...(d.teams || []).map(label),
          ...previousTeams(o).map((t) => "Ex-participante · " + label(t)),
          ...roles.map(label),
          ac.length ? "Com acesso" : "",
        ]
          .filter((s) => s && s !== "—")
          .join(" · "),
        team: d.code,
        role: (d.rights || []).map((r) => rules[r]).join(", "),
        bond: d.prefix || "",
        account:
          (d.admin ? "Administrador" : "Operador") + " · " + label(d.person),
      }[route];
      let name = route === "person" ? short(o) : o.name;
      if (route === "person" && !norm(name).includes(norm(o.name)))
        sub = [o.name, sub].filter(Boolean).join(" · ");
      let full = norm([name, o.name, d.nick, d.distinction, sub].join(" ")),
        rank =
          norm(name) === q
            ? 0
            : full.startsWith(q)
              ? 1
              : full.includes(q)
                ? 2
                : Number.isFinite(personRank(full, q))
                  ? 3
                  : 9;
      if (
        (route === "person" &&
          (filters.participation === "former"
            ? !previousTeams(o).some((t) => !filters.team || filters.team === t)
            : filters.participation === "current"
              ? filters.team
                ? !d.teams?.includes(filters.team)
                : !d.teams?.length
              : filters.team &&
                !associated(o, filters.team) &&
                !isFormer(o, filters.team))) ||
        (filters.bond && d.bond !== filters.bond) ||
        (filters.role && !roles.includes(filters.role)) ||
        (filters.access && !!ac.length !== (filters.access === "yes"))
      )
        rank = 9;
      return { o, name, sub, rank };
    })
    .filter((x) => x.rank < 9)
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        (filters.sort === "desc" ? -1 : 1) *
          pickerCollator.compare(a.o.name, b.o.name),
    );
  box.innerHTML =
    pageOf(box, arr, route, filters, rows)
      .map(({ o, name, sub }) =>
        btn(
          (o.data.logo?.startsWith("data:image/webp;base64,")
            ? '<img alt="" class="tile" src="' + esc(o.data.logo) + '">'
            : '<span class="tile">' +
              esc(name.slice(0, 1).toUpperCase()) +
              "</span>") +
            '<span class="grow">' +
            esc(name) +
            "<small>" +
            esc(sub) +
            "</small></span>" +
            (o.state === "active"
              ? ""
              : o.state === "trash"
                ? "Lixeira"
                : "Arquivado") +
            icon("chevron-right"),
          "open",
          o.id,
          "row",
        ),
      )
      .join("") || '<p class="empty">Nenhum registro encontrado.</p>';
  icons();
}
function modal(title, html, submit, fn) {
  panel.innerHTML =
    '<form><div class="line"><h3>' +
    esc(title) +
    "</h3>" +
    btn("Fechar", "close") +
    '</div><div class="stack">' +
    html +
    '</div><footer><p class="warn" role="alert"></p>' +
    (submit ? '<button class="primary">' + submit + "</button>" : "") +
    "</footer></form>";
  panel.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    if (!fn || busy) return;
    busy = true;
    let b = e.submitter;
    if (b) b.disabled = true;
    try {
      await fn(new FormData(e.target));
    } catch (err) {
      if ($(".warn")) $(".warn").textContent = err.message;
    } finally {
      busy = false;
      if (b) b.disabled = false;
    }
  };
  icons();
  panel.showModal();
}
const input = (caption, name, v = "", extra = "") =>
  "<label>" +
  caption +
  '<input name="' +
  name +
  '" value="' +
  esc(v) +
  '" ' +
  extra +
  "></label>";
const check = (caption, name, v, checked) =>
  '<label class="check"><input type="checkbox" name="' +
  name +
  '" value="' +
  esc(v) +
  '" ' +
  (checked ? "checked" : "") +
  ">" +
  esc(caption) +
  "</label>";
const select = (cap, n, arr, val, empty = "Selecione", req = false) =>
  "<label>" +
  cap +
  '<select name="' +
  n +
  '" ' +
  (req ? "required" : "") +
  '><option value="">' +
  empty +
  "</option>" +
  arr
    .map(
      (o) =>
        '<option value="' +
        esc(o.id) +
        '" ' +
        (val === o.id ? "selected" : "") +
        ">" +
        esc(displayPerson(o)) +
        "</option>",
    )
    .join("") +
  "</select></label>";
const opts = (obj) => Object.entries(obj).map(([id, name]) => ({ id, name }));
function filter() {
  modal(
    "Filtros",
    select(
      "Situação",
      "state",
      opts({ archived: "Arquivados", trash: "Lixeira" }),
      filters.state,
      "Ativos",
    ) +
      (route === "person"
        ? select(
            "Ordem",
            "sort",
            opts({ desc: "Z a A" }),
            filters.sort,
            "A a Z",
          ) +
          select("Ministério", "team", list("team"), filters.team, "Todos") +
          select(
            "Participação",
            "participation",
            opts({ current: "Participante", former: "Ex-participante" }),
            filters.participation,
            "Todos",
          ) +
          select("Vínculo", "bond", list("bond"), filters.bond, "Todos") +
          select("Função", "role", list("role"), filters.role, "Todas") +
          select(
            "Acesso",
            "access",
            opts({ yes: "Com acesso", no: "Sem acesso" }),
            filters.access,
            "Todos",
          )
        : "") +
      btn("Limpar filtros", "clear"),
    "Aplicar",
    (f) => {
      filters = { q: filters.q, ...Object.fromEntries(f) };
      panel.close();
      draw();
    },
  );
}
function assignment(g = {}) {
  permSeq++;
  return (
    "<fieldset>" +
    select("Ministério", "team", list("team"), g.team, "Selecione", true) +
    select("Função", "role", list("role"), g.role, "Selecione", true) +
    input("Válido até", "until", g.until, 'type="date"') +
    (admin
      ? "<details><summary>Exceções da função</summary>" +
        permissions55((r, title) =>
          select(
            title,
            "x" + r,
            opts({ allow: "Permitir", deny: "Bloquear" }),
            g.allow?.includes(r) ? "allow" : g.deny?.includes(r) ? "deny" : "",
            "Padrão",
          ),
        ) +
        "</details>"
      : "") +
    btn("Retirar função", "drop") +
    "</fieldset>"
  );
}
async function imageData(file) {
  if (!file?.size) return;
  let img = await createImageBitmap(file),
    c = document.createElement("canvas");
  c.width = c.height = 144;
  const factor = 144 / Math.max(img.width, img.height),
    w = img.width * factor,
    h = img.height * factor;
  c.getContext("2d").drawImage(img, (144 - w) / 2, (144 - h) / 2, w, h);
  img.close();
  return c.toDataURL("image/webp", 0.85);
}
function edit(o) {
  let k = o?.kind || route,
    d = o?.data || {},
    isAccount = k === "account",
    canEdit =
      admin ||
      (!o && isAccount) ||
      (k === "person" && can(o ? "edit" : "create")),
    active = !o || o.state === "active";
  let html = input(
    isAccount ? "E-mail de acesso" : "Nome",
    "name",
    o?.name,
    'required maxlength="120" ' +
      (isAccount ? 'type="email" ' + (o ? "readonly" : "") : ""),
  );
  if (k === "bond")
    html += input(
      "Sigla",
      "prefix",
      d.prefix,
      'maxlength="12" placeholder="Pr."',
    );
  if (k === "person")
    html +=
      input("Apelido ou nome de exibição", "nick", d.nick) +
      input(
        "Como diferenciar",
        "distinction",
        d.distinction,
        'maxlength="48" placeholder="Ex. Músico"',
      ) +
      "<details><summary>Contatos · " +
      (phones(o).length || "Adicionar") +
      '</summary><div id="phones">' +
      phones(o)
        .map((c, i) => phoneRow({ ...c, primary: i === 0 }, o?.id))
        .join("") +
      '</div><button type="button" id="morePhones">+ Telefone</button></details>' +
      select(
        "Vínculo com a igreja",
        "bond",
        list("bond"),
        d.bond,
        "Sem vínculo",
      ) +
      rosterFields(o) +
      "<details><summary>Atendimento sem participação</summary>" +
      list("team")
        .map((t) =>
          check(
            "Atender · " + t.name,
            "financial",
            t.id,
            d.financial?.includes(t.id),
          ),
        )
        .join("") +
      "</details><details " +
      (d.note ? "open" : "") +
      '><summary>Observação</summary><label><textarea name="note" maxlength="600">' +
      esc(d.note) +
      "</textarea></label></details>" +
      list("account")
        .filter((a) => a.data.person === o?.id)
        .map(
          (a) =>
            "<small>" +
            esc(a.name) +
            " · " +
            esc(
              a.data.admin
                ? "Administrador"
                : a.data.assignments
                    .map((g) => label(g.role) + " · " + label(g.team))
                    .join(", "),
            ) +
            "</small>",
        )
        .join("");
  if (k === "team")
    html +=
      input("Sigla", "code", d.code, 'maxlength="15"') +
      input("Cor", "color", d.color || "#145845", 'type="color"') +
      '<label>Símbolo<input type="file" name="logo" accept="image/png,image/jpeg,image/webp"></label>' +
      (d.logo ? check("Remover símbolo", "remove", "yes", false) : "") +
      select(
        "Responsável",
        "manager",
        list("person"),
        d.manager,
        "Sem responsável",
      ) +
      (o ? ministryRoster(o.id) : "");
  if (k === "role")
    html +=
      "<fieldset><legend>Permissões</legend>" +
      permissions55((r, v) => check(v, "rights", r, d.rights?.includes(r))) +
      "</fieldset>";
  if (isAccount)
    html +=
      select("Pessoa", "person", list("person"), d.person, "Selecione", true) +
      (admin ? check("Administrador global", "admin", "yes", d.admin) : "") +
      '<div id="assign">' +
      (d.assignments || []).map(assignment).join("") +
      "</div>" +
      btn("Adicionar função", "addrole");
  if (!canEdit || !active) html = "<fieldset disabled>" + html + "</fieldset>";
  if (o && admin)
    html +=
      '<div class="line">' +
      (active
        ? btn(isAccount ? "Suspender" : "Arquivar", "archived", o.id)
        : btn("Restaurar", "active", o.id)) +
      (o.state !== "trash" ? btn("Excluir", "trash", o.id, "danger") : "") +
      "</div>";
  modal(kinds[k][1], html, canEdit && active ? "Salvar" : "", async (f) => {
    let name = f.get("name").trim(),
      data = { ...d };
    if (!name) throw Error("Informe o nome.");
    if (k === "bond") data.prefix = f.get("prefix").trim();
    if (k === "person") {
      const contacts = readPhones();
      let other = model.items.find(
        (x) => x.kind === k && x.id !== o?.id && soft(x.name) === soft(name),
      );
      if (
        other &&
        !confirm(
          "Já existe um cadastro parecido: " +
            displayPerson(other) +
            ". São pessoas diferentes?",
        )
      )
        return;
      Object.assign(data, {
        nick: f.get("nick").trim(),
        distinction: f.get("distinction").trim(),
        contacts,
        contact: contacts[0]?.phone || "",
        financial: [
          ...new Set([
            ...f.getAll("financial"),
            ...(d.teams || []).filter((t) => !f.getAll("teams").includes(t)),
          ]),
        ].filter((t) => !f.getAll("teams").includes(t)),
        teams: f.getAll("teams"),
        bond: f.get("bond"),
        note: f.get("note"),
      });
    }
    if (k === "team")
      Object.assign(data, {
        color: f.get("color"),
        code: f.get("code"),
        manager: f.get("manager"),
        logo: f.has("remove")
          ? ""
          : (await imageData(f.get("logo"))) || d.logo || "",
      });
    if (k === "role") {
      data.rights = f.getAll("rights");
      if (
        data.rights.some((r) => ["dues", "campaign", "waive"].includes(r)) &&
        !data.rights.includes("collect")
      )
        data.rights.push("collect");
      if (
        data.rights.some((r) =>
          [
            "collect",
            "post",
            "verify",
            "attach",
            "credit",
            "reverse",
            "close",
            "reopen",
          ].includes(r),
        ) &&
        !data.rights.includes("finance")
      )
        data.rights.push("finance");
      if (data.rights.length && !data.rights.includes("view"))
        data.rights.push("view");
      if (o) {
        let count = list("account").filter((a) =>
          a.data.assignments.some((g) => g.role === o.id),
        ).length;
        if (count && !confirm("Atualizar a função de " + count + " conta(s)?"))
          return;
      }
    }
    if (isAccount) {
      data.admin = admin && f.has("admin");
      data.person = f.get("person");
      data.assignments = f.getAll("team").map((team, i) => ({
        team,
        role: f.getAll("role")[i],
        until: f.getAll("until")[i],
        allow: Object.keys(rules).filter(
          (r) => f.getAll("x" + r)[i] === "allow",
        ),
        deny: Object.keys(rules).filter((r) => f.getAll("x" + r)[i] === "deny"),
      }));
      if (!data.admin && !data.assignments.length)
        throw Error("Adicione uma função ao operador.");
      if (
        data.admin !== !!d.admin &&
        !confirm("Confirmar alteração de administrador global?")
      )
        return;
    }
    const archive =
      k === "person" && panel.querySelector("form").dataset.archive === "yes";
    if (archive && data.teams.length)
      throw Error("Para arquivar, registre todas as saídas.");
    const transitions =
      k === "person" ? await participationChanges(o, data) : {};
    if (!transitions) return;
    const saved = await rpc("save", {
      id: o?.id,
      rev: o?.rev,
      kind: k,
      name,
      data,
      archive,
      changes: transitions,
    });
    panel.close();
    if (!o) filters = {};
    if (
      o &&
      k === "person" &&
      model &&
      saved?.id === o.id &&
      saved.rev > o.rev
    ) {
      model.items = model.items.map((p) => (p.id === saved.id ? saved : p));
      draw();
    }
    await load();
    if (archive) {
      const archived = find(o.id);
      toast("Arquivado. Desfazer restaura só o cadastro.", () =>
        state(archived, "active", true).catch((e) => toast(e.message)),
      );
    } else toast("Cadastro salvo.");
  });
  if (k === "person") {
    wirePhones(o?.id);
    bindRoster(o);
  }
  if (k === "role" || k === "account") {
    countRights();
    panel.querySelector("form").addEventListener("change", countRights);
  }
  const roster = panel.querySelector("#rosterQuery");
  if (roster) {
    const box = $("#rosterPeople"),
      nodes = [...box.children];
    pageStates.delete("roster");
    roster.oninput = () => {
      const hits = nodes.filter((n) =>
        Number.isFinite(personRank(n.textContent, roster.value)),
      );
      pageNodes(box, nodes, hits, "roster", roster.value);
      $("#rosterEmpty").hidden = !!hits.length;
    };
    roster.oninput();
  }
}
async function state(o, next, undo = false) {
  if (
    !undo &&
    o.kind === "person" &&
    next !== "active" &&
    o.state === "active" &&
    o.data.teams?.length
  )
    throw Error(
      "Registre a saída dos ministérios e salve antes de arquivar ou excluir.",
    );

  if (
    !undo &&
    o.kind === "account" &&
    !confirm("Alterar o acesso desta conta?")
  )
    return;
  let saved = await rpc("state", { id: o.id, rev: o.rev, state: next });
  panel.close();
  await load();
  if (model)
    toast(
      undo ? "Alteração desfeita." : actions[next] + " concluída.",
      undo
        ? null
        : () => state(saved, o.state, true).catch((e) => toast(e.message)),
    );
}
document.addEventListener("click", async (e) => {
  let b = e.target.closest("[data-act]");
  if (!b || busy) return;
  let { act, id } = b.dataset;
  try {
    if (act.startsWith("launch-")) return await launchAction(act.slice(7), id);
    if (act.startsWith("due-")) return await dueAction(act.slice(4), id);
    if (act.startsWith("kit-")) return await kitchenAction(act.slice(4), id);
    if (act.startsWith("fin-")) return await financeAction(act.slice(4), id);
    switch (act) {
      case "go":
        route = id;
        filters = {};
        draw();
        break;
      case "out":
        login();
        await db.auth.signOut({ scope: "local" });
        break;
      case "open":
        edit(find(id));
        break;
      case "new":
        edit();
        break;
      case "close":
        panel.close();
        draw();
        break;
      case "filter":
        filter();
        break;
      case "clear":
        filters = {};
        panel.close();
        draw();
        break;
      case "addrole":
        $("#assign").insertAdjacentHTML("beforeend", assignment());
        countRights();
        $("#assign").lastElementChild.scrollIntoView();
        break;
      case "drop":
        b.closest("fieldset").remove();
        break;
      case "archived":
      case "trash":
      case "active":
        if (
          act === "archived" &&
          find(id).kind === "person" &&
          find(id).data.teams?.length
        ) {
          if (
            !confirm(
              "Registrar a saída de todos os ministérios e preparar o arquivamento?",
            )
          )
            return;
          panel
            .querySelectorAll(".team55 input[name=teams]:checked")
            .forEach((field) => field.click());
          panel.querySelector(".transition55:not([hidden]) input")?.focus();
          panel.querySelector("footer .primary").textContent =
            "Salvar e arquivar";
          panel.querySelector("form").dataset.archive = "yes";
          return;
        }
        await state(find(id), act);
        break;
      case "revoke":
        if (confirm("Encerrar esta sessão?")) {
          await rpc("revoke", { id });
          await load();
        }
        break;
    }
  } catch (err) {
    if (panel.open) $(".warn").textContent = err.message;
    else toast(err.message);
  }
});
async function init() {
  if (!db)
    return login("Falha ao carregar o serviço de acesso. Recarregue a página.");
  let {
    data: { session },
  } = await db.auth.getSession();
  if (expiredLink) history.replaceState(null, "", location.pathname);
  if (!session || expiredLink) {
    settingPassword = false;
    login(expiredLink ? "Link inválido ou vencido. Solicite outro." : "");
  } else if (settingPassword) {
    try {
      await rpc("hello", { device: navigator.userAgent.slice(-100) });
      login();
    } catch {
      settingPassword = false;
      login("Acesso indisponível. Consulte a administração.");
    }
  } else {
    changes = session.user.id;
    await load(true);
  }
  db.auth.onAuthStateChange((event, s) => {
    if (event === "SIGNED_OUT") {
      const reset = settingPassword;
      settingPassword = false;
      changes = null;
      if (reset || !$("#login")) login();
    }
    if (settingPassword) return;
    if (event === "SIGNED_IN" && s && (!model || s.user.id !== changes)) {
      changes = s.user.id;
      setTimeout(() => load(true), 0);
    }
  });
}
document.addEventListener("visibilitychange", () => {
  if (activeTab && !document.hidden) load();
});
window.addEventListener("online", () => {
  if (activeTab) load();
});
window.addEventListener("offline", () => toast("Sem conexão."));
setInterval(() => {
  if (activeTab && !document.hidden && !busy) load();
}, 30000);
window.addEventListener("DOMContentLoaded", () =>
  init().catch(() => login("Recarregue a página para tentar novamente.")),
);
