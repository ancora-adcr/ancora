"use strict";
// Keep the form controls as the source of truth, including dynamically added phones.
const pickerCollator = new Intl.Collator("pt-BR", { numeric: true });
function ministryRoster(id) {
  const people = list("person").filter((p) => p.data.teams.includes(id));
  if (!people.length) return "";
  return (
    "<details><summary>Participantes · " +
    people.length +
    "</summary>" +
    (people.length > 5
      ? '<input id="rosterQuery" type="search" aria-label="Buscar participante" placeholder="Buscar participante">'
      : "") +
    '<ul class="yearChoices" id="rosterPeople">' +
    people
      .map(
        (p) =>
          "<li>" +
          esc(displayPerson(p) + (p.data.nick ? " · " + p.data.nick : "")) +
          "</li>",
      )
      .join("") +
    '</ul><small hidden id="rosterEmpty">Nenhum resultado</small></details>'
  );
}
const recentPeople = new Set();
const personFields = new Set([
  "manager",
  "owner",
  "person",
  "member",
  "payer",
  "who",
]);
function personRank(value, query) {
  const q = norm(query);
  if (!q) return 0;
  const v = norm(value);
  if (v === q) return 0;
  if (v.startsWith(q)) return 1;
  if (v.includes(q)) return 2;
  if (/\d/.test(q)) return Infinity;
  const relaxed = soft(q);
  if (!relaxed) return Infinity;
  const text = soft(v);
  if (text.includes(relaxed)) return 3;
  if (
    !/\d/.test(relaxed) &&
    relaxed.length >= 4 &&
    text.split(/\s+/).some((w) => {
      if (Math.abs(w.length - relaxed.length) > 1 || w[0] !== relaxed[0])
        return false;
      let i = 0,
        j = 0,
        errors = 0;
      while (i < w.length && j < relaxed.length) {
        if (w[i] === relaxed[j]) {
          i++;
          j++;
          continue;
        }
        if (++errors > 1) return false;
        if (w.length >= relaxed.length) i++;
        if (w.length <= relaxed.length) j++;
      }
      return errors + w.length - i + relaxed.length - j <= 1;
    })
  )
    return 4;
  return Infinity;
}
function personInfo(p) {
  if (!p) return "";
  displayPerson(p);
  const d = p.data;
  return [
    ...new Set(
      [
        d.nick,
        d.distinction,
        ...(nameIndex.roles.get(p.id) || []),
        find(d.bond)?.name,
        ...(d.teams || []).map((t) => find(t)?.name),
      ].filter(Boolean),
    ),
  ].join(" · ");
}
function pickRows(items, q) {
  const recents = [...recentPeople].reverse();
  return items
    .map((item) => {
      const rank = Math.min(
        personRank(item.name, q),
        personRank(item.title, q),
        personRank(item.info, q),
        personRank(item.nick, q),
      );
      const i = recents.indexOf(item.id);
      return { ...item, rank, order: i < 0 ? Infinity : i };
    })
    .filter((x) => Number.isFinite(x.rank))
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        a.order - b.order ||
        pickerCollator.compare(a.name, b.name),
    );
}
function rememberChoice(id) {
  recentPeople.delete(id);
  recentPeople.add(id);
  if (recentPeople.size > 8)
    recentPeople.delete(recentPeople.values().next().value);
}
function pickItem(p) {
  return {
    id: p.id,
    name: p.name,
    title: displayPerson(p),
    nick: p.data.nick,
    info: personInfo(p),
  };
}
function selectChoices(s, person) {
  const byId = person ? new Map(list("person").map((p) => [p.id, p])) : null;
  return Array.from(s.options)
    .filter((o) => o.value && !o.disabled)
    .flatMap((o) => {
      if (!person) return [{ id: o.value, name: o.text, title: o.text }];
      const p = byId.get(o.value);
      return p ? [{ ...pickItem(p), title: o.text }] : [];
    });
}
function quickScope(s) {
  if (
    !personFields.has(s.name) ||
    s.name === "who" ||
    (s.name === "owner" && !admin) ||
    s.closest("form")?.querySelector("[name=from]") ||
    s.options[0]?.text === "Todas"
  )
    return;
  const scope = { cantina: kt, cash: teamId, collect: scopeD }[route];
  if (
    scope &&
    (admin ||
      ["create", "view"].every((r) => model.rights?.[scope]?.includes(r)))
  )
    return scope;
  if (admin && ["manager", "person", "owner"].includes(s.name) && !scope)
    return "";
}
function enhanceSelect(s) {
  if (s.hidden || s.dataset.enhanced) return;
  const person = personFields.has(s.name);
  if (!person && s.options.length <= 5) return;
  const cap =
    s.parentElement.firstChild.nodeType === 3
      ? s.parentElement.firstChild.textContent.trim()
      : "";
  const title =
    s.dataset.caption ||
    (s.parentElement.firstChild === s ? "" : cap) ||
    {
      annualYear: "Ano",
      planD: "Campanha",
      kTeam: "Ministério",
      scope: "Ministério",
      ministryD: "Ministério",
    }[s.name] ||
    "Selecionar";
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "pickTrigger";
  trigger.setAttribute("aria-haspopup", "dialog");
  function sync() {
    const empty = !Array.from(s.options).some((o) => o.value && !o.disabled);
    trigger.textContent = s.selectedOptions[0]?.text || "Selecione";
    trigger.disabled = s.disabled || (empty && quickScope(s) === undefined);
    if (trigger.disabled && empty)
      trigger.textContent = "Nenhuma opção disponível";
    trigger.setAttribute("aria-label", title + " · " + trigger.textContent);
    trigger.removeAttribute("aria-invalid");
  }
  s.dataset.enhanced = "1";
  s.hidden = true;
  s.before(trigger);
  sync();
  s.addEventListener("change", sync);
  s.addEventListener("invalid", (e) => {
    e.preventDefault();
    trigger.setAttribute("aria-invalid", "true");
    if (
      !s.form?.querySelector(":invalid") ||
      s.form.querySelector(":invalid") === s
    ) {
      trigger.focus();
      const warn = s.form?.querySelector(".warn");
      if (warn) warn.textContent = "Selecione uma opção em " + title + ".";
    }
  });
  trigger.onclick = () => openPicker(s, title, person);
}
function openPicker(s, title, person) {
  const dlg = document.createElement("dialog");
  dlg.className = "choiceSheet";
  dlg.setAttribute("aria-label", title);
  dlg.innerHTML =
    '<div class="line"><h3>' +
    esc(title) +
    '</h3><button type="button">Fechar</button></div>' +
    '<input type="search" autocomplete="off" autofocus aria-label="Buscar" placeholder="' +
    (person ? "Buscar pessoa" : "Buscar") +
    '">' +
    '<div class="pickResults"></div><div class="pickActions"></div>';
  document.body.append(dlg);
  const q = dlg.querySelector("input"),
    rows = dlg.querySelector(".pickResults"),
    actions = dlg.lastElementChild;
  const options = selectChoices(s, person),
    scope = quickScope(s),
    session = model.sid;
  let saving = false;
  const guard = () => {
    if (
      !s.isConnected ||
      !model ||
      session !== model.sid ||
      (panel.contains(s) && !panel.open)
    )
      dlg.close();
  };
  const watch = new MutationObserver(guard);
  watch.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["open"],
  });
  dlg.onclose = () => {
    watch.disconnect();
    dlg.remove();
  };
  dlg.oncancel = (e) => {
    if (saving) e.preventDefault();
  };
  dlg.onkeydown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (!saving) dlg.close();
    }
  };
  const viewport = window.visualViewport;
  const fit = () =>
    dlg.style.setProperty(
      "--visibleHeight",
      Math.max(140, viewport.height - 55) + "px",
    );
  if (viewport) {
    fit();
    viewport.addEventListener("resize", fit);
    dlg.addEventListener("close", () =>
      viewport.removeEventListener("resize", fit),
    );
  }
  dlg.querySelector("button").onclick = () => {
    if (!saving) dlg.close();
  };
  function choose(id) {
    if (!s.isConnected) return dlg.close();
    if (person && id && find(id)?.state !== "active") {
      rows.textContent = "Cadastro indisponível.";
      return;
    }
    s.value = id;
    if (person && id) rememberChoice(id);
    dlg.close();
    for (const type of ["input", "change"])
      s.dispatchEvent(new Event(type, { bubbles: true }));
  }
  pageStates.delete("picker");
  function paint() {
    const found = !person && !q.value ? options : pickRows(options, q.value);
    rows.innerHTML =
      pageOf(rows, found, "picker", q.value, paint)
        .map(
          (x) =>
            '<button type="button" data-choice="' +
            esc(x.id) +
            '" aria-pressed="' +
            (s.value === x.id) +
            '"><span>' +
            esc(x.title) +
            (x.info ? "<small>" + esc(x.info) + "</small>" : "") +
            "</span>" +
            (s.value === x.id
              ? "✓"
              : !q.value && recentPeople.has(x.id)
                ? "<small>Recente</small>"
                : "") +
            "</button>",
        )
        .join("") || '<p role="status">Nenhum resultado</p>';
    rows.scrollTop = 0;
  }
  rows.onclick = (e) => {
    const b = e.target.closest("[data-choice]");
    if (b) choose(b.dataset.choice);
  };
  q.oninput = paint;
  q.onkeydown = (e) => {
    if (e.key === "Enter" || e.key === "ArrowDown") {
      e.preventDefault();
      rows.querySelector("button")?.focus();
    }
  };
  if (!s.required && s.options[0]?.value === "") {
    const clear = document.createElement("button");
    clear.textContent = s.options[0].text;
    clear.onclick = () => choose("");
    actions.append(clear);
  }
  if (scope !== undefined) {
    const add = document.createElement("button");
    add.textContent = "+ Cadastrar pessoa";
    add.onclick = () => {
      const old = q.value.trim();
      q.hidden = true;
      dlg.querySelector(".paging")?.remove();
      rows.innerHTML =
        '<label>Nome<input maxlength="120" autocomplete="off"></label>' +
        (scope
          ? "<small>Atendimento · " + esc(label(scope)) + "</small>"
          : "") +
        '<p class="warn" role="alert"></p>';
      const field = rows.querySelector("input");
      field.value = old.slice(0, 120);
      field.focus();
      const back = document.createElement("button"),
        save = document.createElement("button");
      back.textContent = "Voltar";
      save.textContent = "Salvar e selecionar";
      save.className = "primary";
      const originals = [...actions.children];
      actions.replaceChildren(back, save);
      back.onclick = () => {
        q.hidden = false;
        actions.replaceChildren(...originals);
        paint();
        q.focus();
      };
      save.onclick = async () => {
        const name = field.value.trim(),
          warn = rows.querySelector(".warn");
        if (!name) {
          warn.textContent = "Informe o nome.";
          return;
        }
        if (
          model.items.some(
            (p) => p.kind === "person" && soft(p.name) === soft(name),
          ) &&
          !confirm("Já existe um cadastro parecido. É outra pessoa?")
        )
          return;
        saving = save.disabled = back.disabled = field.disabled = true;
        try {
          const saved = await rpc("save", {
            kind: "person",
            name,
            data: {
              teams: [],
              financial: scope ? [scope] : [],
              nick: "",
              bond: "",
              contacts: [],
              contact: "",
              note: "",
            },
          });
          if (!model || model.sid !== session || !dlg.open) return;
          if (!find(saved.id)) model.items.push(saved);
          for (const other of panel.querySelectorAll("select")) {
            if (!personFields.has(other.name) || other.name === "who") continue;
            if (!Array.from(other.options).some((o) => o.value === saved.id))
              other.add(new Option(saved.name, saved.id));
          }
          choose(saved.id);
        } catch (err) {
          warn.textContent = err.message;
        } finally {
          saving = save.disabled = back.disabled = field.disabled = false;
        }
      };
    };
    actions.append(add);
  }
  paint();
  dlg.showModal();
}
new MutationObserver((changes) => {
  for (const c of changes)
    for (const el of c.addedNodes) {
      if (el.nodeType !== 1) continue;
      if (el.matches("select")) enhanceSelect(el);
      el.querySelectorAll("select").forEach(enhanceSelect);
    }
}).observe(document.body, { childList: true, subtree: true });

// Free text remains valid for visitors and for shared orders.
function suggestNames(field, multi) {
  const box = document.createElement("div");
  box.className = "nameHints";
  field.closest("label").after(box);
  let choosing = false;
  function refresh() {
    if (choosing) return;
    const parts = multi ? field.value.split(",") : [field.value];
    const query = parts.pop().trim();
    const base = parts.length ? parts.join(",") + ", " : "";
    box.replaceChildren();
    if (!query) return;
    const choices = pickRows(
      list("person")
        .filter((p) => associated(p, kt))
        .map(pickItem),
      query,
    ).filter((x) => (base + x.title).length <= field.maxLength);
    const results = document.createElement("div");
    box.append(results);
    function paint() {
      results.replaceChildren();
      for (const x of pageOf(
        results,
        choices,
        "hint-" + field.name,
        [kt, query, base],
        paint,
      )) {
        const next = base + x.title;
        if (next.length > field.maxLength) continue;
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = x.title + (x.info ? " · " + x.info : "");
        button.onmousedown = (e) => e.preventDefault();
        button.onclick = () => {
          choosing = true;
          field.value = next;
          rememberChoice(x.id);
          field.dispatchEvent(new Event("input", { bubbles: true }));
          box.replaceChildren();
          field.focus();
          choosing = false;
        };
        results.append(button);
      }
    }
    paint();
  }
  field.autocomplete = "off";
  field.addEventListener("input", refresh);
  function hide(e) {
    if (!box.contains(e.relatedTarget)) box.replaceChildren();
  }
  field.addEventListener("blur", hide);
  box.addEventListener("focusout", hide);
}
