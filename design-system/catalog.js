"use strict";

const search = document.querySelector(".catalog-search");
const query = document.querySelector("#component-query");
const clear = document.querySelector("#clear-query");
const result = document.querySelector("#search-result");
let resultTimer;

function normalize(value) {
  return value.normalize("NFD").replace(/\p{Mark}/gu, "").toLocaleLowerCase("es").trim();
}

const groups = [...document.querySelectorAll("[data-group]")].map((group) => ({
  group,
  entries: [...group.querySelectorAll("[data-entry]")].map((entry) => ({
    entry,
    name: normalize(entry.querySelector("h4").textContent + " " + entry.querySelector(".aliases").textContent),
  })),
}));

function filterEntries() {
  const terms = normalize(query.value).split(/\s+/).filter(Boolean);
  let count = 0;

  for (const { group, entries } of groups) {
    let visible = 0;

    for (const { entry, name } of entries) {
      const matches = terms.every((term) => name.includes(term));
      entry.hidden = !matches;
      visible += Number(matches);
    }

    group.hidden = visible === 0;
    count += visible;
  }

  clear.disabled = query.value.length === 0;
  const message = count === 0
    ? "No hay componentes que coincidan."
    : `${count} ${count === 1 ? "componente" : "componentes"}`;

  clearTimeout(resultTimer);
  if (search.hidden) {
    result.textContent = message;
  } else if (result.textContent !== message) {
    resultTimer = setTimeout(() => {
      result.textContent = message;
    }, 200);
  }
}

function revealLinkedEntry() {
  const target = document.getElementById(location.hash.slice(1));

  if (target?.closest("[hidden]")) {
    query.value = "";
    filterEntries();
    target.scrollIntoView();
  }
}

query.addEventListener("input", (event) => {
  if (!event.isComposing) filterEntries();
});
query.addEventListener("compositionend", filterEntries);
clear.addEventListener("click", () => {
  query.value = "";
  query.focus();
  filterEntries();
});

addEventListener("hashchange", revealLinkedEntry);
filterEntries();
revealLinkedEntry();
search.hidden = false;

const supportsPopover = typeof HTMLElement.prototype.showPopover === "function";

for (const trigger of document.querySelectorAll("[data-popover-trigger]")) {
  const panel = document.getElementById(trigger.getAttribute("popovertarget"));

  if (supportsPopover) {
    panel.hidden = false;
    continue;
  }

  panel.removeAttribute("popover");
  panel.dataset.inline = "";
  trigger.removeAttribute("popovertarget");
  trigger.setAttribute("aria-controls", panel.id);
  trigger.setAttribute("aria-expanded", "false");
  trigger.addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    trigger.setAttribute("aria-expanded", String(!panel.hidden));
  });
  trigger.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !panel.hidden) {
      panel.hidden = true;
      trigger.setAttribute("aria-expanded", "false");
    }
  });
}

for (const example of document.querySelectorAll("[data-sample-menu]")) {
  const trigger = example.querySelector("button");
  const menu = example.querySelector('[role="menu"]');
  const items = [...menu.querySelectorAll('[role="menuitem"]')];

  if (supportsPopover) {
    menu.hidden = false;
    trigger.setAttribute("popovertarget", menu.id);
    menu.addEventListener("toggle", () => {
      trigger.setAttribute("aria-expanded", String(menu.matches(":popover-open")));
    });
  } else {
    menu.removeAttribute("popover");
    menu.dataset.inline = "";
  }

  function isOpen() {
    return supportsPopover ? menu.matches(":popover-open") : !menu.hidden;
  }

  function openMenu(item) {
    if (!isOpen()) {
      if (supportsPopover) menu.showPopover({ source: trigger });
      else menu.hidden = false;
    }

    trigger.setAttribute("aria-expanded", "true");
    item.focus();
  }

  function closeMenu() {
    if (supportsPopover) menu.hidePopover();
    else menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
  }

  trigger.addEventListener("click", (event) => {
    event.preventDefault();
    if (isOpen()) closeMenu();
    else openMenu(event.detail === 0 ? items[0] : trigger);
  });

  trigger.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    openMenu(event.key === "ArrowDown" ? items[0] : items.at(-1));
  });

  menu.addEventListener("keydown", (event) => {
    const current = items.indexOf(document.activeElement);
    const destination = {
      ArrowDown: (current + 1) % items.length,
      ArrowUp: (current - 1 + items.length) % items.length,
      Home: 0,
      End: items.length - 1,
    }[event.key];

    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
      trigger.focus();
    } else if (destination !== undefined) {
      event.preventDefault();
      items[destination].focus();
    }
  });

  menu.addEventListener("click", (event) => {
    if (!event.target.closest('[role="menuitem"]')) return;
    closeMenu();
    trigger.focus();
  });

  example.addEventListener("focusout", (event) => {
    if (isOpen() && event.relatedTarget && !example.contains(event.relatedTarget)) closeMenu();
  });
}

for (const example of document.querySelectorAll("[data-sample-tabs]")) {
  const tablist = example.querySelector('[role="tablist"]');
  const tabs = [...tablist.querySelectorAll('[role="tab"]')];

  function selectTab(active) {
    for (const tab of tabs) {
      const selected = tab === active;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      document.getElementById(tab.getAttribute("aria-controls")).hidden = !selected;
    }
  }

  tablist.addEventListener("click", (event) => {
    const tab = event.target.closest('[role="tab"]');
    if (tab) selectTab(tab);
  });

  tablist.addEventListener("keydown", (event) => {
    const current = tabs.indexOf(event.target);
    if (current < 0) return;
    const destination = {
      ArrowRight: (current + 1) % tabs.length,
      ArrowLeft: (current - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];

    if (destination === undefined) return;
    event.preventDefault();
    selectTab(tabs[destination]);
    tabs[destination].focus();
  });
}

for (const trigger of document.querySelectorAll("[data-sample-dialog]")) {
  const dialog = document.getElementById(trigger.dataset.sampleDialog);
  const stage = trigger.closest(".sample-stage");
  const draft = stage.querySelector("[data-sample-draft]");

  trigger.addEventListener("click", () => {
    if (draft) {
      const field = draft.querySelector("input");
      if (field.value === field.defaultValue) {
        stage.querySelector(".sample-response").textContent = "No hay cambios para descartar.";
        return;
      }
      stage.querySelector(".sample-response").textContent = "";
    }
    dialog.returnValue = "";
    dialog.showModal();
  });

  dialog.addEventListener("close", () => {
    if (dialog.returnValue !== "confirm") return;
    draft?.reset();
    stage.querySelector(".sample-response").textContent = "Borrador descartado en la muestra.";
  });

  draft?.addEventListener("submit", (event) => event.preventDefault());
}

for (const tip of document.querySelectorAll("[data-sample-tip]")) {
  tip.addEventListener("pointerenter", () => delete tip.dataset.dismissed);
  tip.addEventListener("focusin", () => delete tip.dataset.dismissed);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && tip.matches(":hover, :focus-within")) tip.dataset.dismissed = "";
  });
}

for (const input of document.querySelectorAll("[data-sample-filter]")) {
  const scope = input.closest(".sample-dialog, .sample-stage");
  const rows = [...scope.querySelectorAll(".sample-result-list li")];
  const feedback = scope.querySelector(".sample-response");

  input.addEventListener("input", () => {
    const term = normalize(input.value);
    for (const row of rows) {
      row.hidden = !normalize(row.textContent).includes(term);
    }
    feedback.textContent = rows.every((row) => row.hidden) ? "No hay coincidencias." : "";
  });
}

const sampleDateFormat = new Intl.DateTimeFormat("es-VE", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

const week = document.querySelector("[data-sample-week]");
const weekDays = [...week.querySelectorAll("[data-week-day]")];
const weekRecords = [...week.querySelectorAll("[data-week-record]")];
const weekRange = week.querySelector("[data-week-range]");
const weekEmpty = week.querySelector("[data-week-empty]");
const weekDayFormat = new Intl.DateTimeFormat("es-VE", { weekday: "short", day: "numeric", timeZone: "UTC" });
const weekRangeFormat = new Intl.DateTimeFormat("es-VE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
let weekOffset = 0;

week.addEventListener("click", (event) => {
  const step = event.target.closest("[data-week-step]");
  if (!step) return;
  weekOffset += Number(step.dataset.weekStep);

  const start = new Date(week.dataset.sampleWeek + "T00:00:00Z");
  start.setUTCDate(start.getUTCDate() + weekOffset * 7);
  const day = new Date(start);

  for (const heading of weekDays) {
    heading.dateTime = day.toISOString().slice(0, 10);
    heading.textContent = weekDayFormat.format(day);
    day.setUTCDate(day.getUTCDate() + 1);
  }

  day.setUTCDate(day.getUTCDate() - 1);
  weekRange.value = weekRangeFormat.formatRange(start, day);
  for (const record of weekRecords) record.hidden = Number(record.dataset.weekRecord) !== weekOffset;
  weekEmpty.hidden = weekRecords.some((record) => !record.hidden);
});

const summaryService = document.querySelector("[data-sample-summary]");
summaryService.addEventListener("change", () => {
  summaryService.closest(".sample-stage").querySelector("[data-sample-summary-value]").value =
    summaryService.selectedOptions[0].text;
});

const spinnerTrigger = document.querySelector("[data-sample-spinner]");
const spinnerDemo = spinnerTrigger.closest(".sample-spinner-demo");
const spinner = spinnerDemo.querySelector(".sample-spinner");
const spinnerStatus = spinnerDemo.querySelector(".sample-spinner-state");

spinnerTrigger.addEventListener("click", () => {
  if (spinnerTrigger.getAttribute("aria-disabled") === "true") return;
  spinnerTrigger.setAttribute("aria-disabled", "true");
  spinnerStatus.textContent = "Cargando citas…";
  spinner.hidden = false;
  spinner.classList.add("is-spinning");

  setTimeout(() => {
    spinner.classList.remove("is-spinning");
    spinner.hidden = true;
    spinnerTrigger.removeAttribute("aria-disabled");
    spinnerStatus.textContent = "Citas listas en la muestra.";
  }, 1000);
});

const order = document.querySelector("[data-sample-order]");
const orderList = order.closest(".sample-stage").querySelector(".sample-result-list");
const orderItems = [...orderList.children];
order.addEventListener("change", () => {
  orderList.append(...(order.value === "asc" ? orderItems : orderItems.toReversed()));
});

for (const chip of document.querySelectorAll("[data-sample-toggle]")) {
  chip.addEventListener("click", () => {
    const selected = chip.getAttribute("aria-pressed") === "false";
    chip.setAttribute("aria-pressed", String(selected));
    chip.closest(".sample-stage").querySelector(".sample-response").textContent =
      selected ? chip.dataset.selectedMessage : chip.dataset.clearedMessage;
  });
}

for (const form of document.querySelectorAll("[data-sample-validation]")) {
  const fields = [...form.querySelectorAll("input[required]")];
  const summary = form.querySelector(".sample-error-summary");
  const feedback = form.querySelector(".sample-response");

  function showFieldError(field, hasError) {
    const message = document.getElementById(field.getAttribute("aria-describedby"));
    field.setAttribute("aria-invalid", String(hasError));
    message.hidden = !hasError;

    const issue = summary?.querySelector(`[data-sample-issue="${field.id}"]`);
    if (issue) issue.hidden = !hasError;
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const invalid = fields.filter((field) => !field.validity.valid);

    for (const field of fields) showFieldError(field, invalid.includes(field));
    if (summary) summary.hidden = invalid.length === 0;
    feedback.textContent = invalid.length ? "" : "Los datos son válidos en la muestra.";

    if (invalid.length) (summary ?? invalid[0]).focus();
  });

  form.addEventListener("input", (event) => {
    const field = event.target;
    feedback.textContent = "";

    if (field.getAttribute("aria-invalid") === "true" && field.validity.valid) {
      showFieldError(field, false);
      if (summary && fields.every((item) => item.getAttribute("aria-invalid") === "false")) summary.hidden = true;
    }
  });

  summary?.addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (!link) return;
    event.preventDefault();
    document.getElementById(link.hash.slice(1)).focus();
  });
}

const metricPeriod = document.querySelector("[data-metric-period]");
const metricPeriodValue = document.querySelector("[data-metric-period-value]");
metricPeriod.addEventListener("change", () => {
  metricPeriodValue.value = metricPeriod.value;
});

for (const chart of document.querySelectorAll("[data-line-plot]")) {
  const canvas = chart.querySelector("canvas");
  const context = canvas.getContext("2d");
  if (!context) continue;

  const min = Number(chart.dataset.plotMin);
  const max = Number(chart.dataset.plotMax);
  const points = [...chart.querySelectorAll("tbody tr")].map((row) =>
    [...row.querySelectorAll("[data-plot-value]")].map(({ dataset }) =>
      dataset.plotValue === "" ? null : Number(dataset.plotValue),
    ),
  );

  function drawPlot() {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (width === 0 || height === 0) return;

    const styles = getComputedStyle(chart);
    const pixelRatio = devicePixelRatio;
    const padding = 6;
    const plotWidth = width - padding * 2;
    const plotHeight = height - padding * 2;
    const xAt = (index) => padding + index * plotWidth / (points.length - 1);
    const yAt = (value) => padding + (max - value) * plotHeight / (max - min);

    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.strokeStyle = styles.getPropertyValue("--color-border");
    context.beginPath();

    for (const tick of [max, (max + min) / 2, min]) {
      context.moveTo(padding, yAt(tick));
      context.lineTo(width - padding, yAt(tick));
    }

    context.stroke();

    for (const [index] of points[0].entries()) {
      const color = styles.getPropertyValue(index === 0 ? "--color-accent" : "--color-text-secondary");
      context.strokeStyle = color;
      context.fillStyle = color;
      context.lineWidth = 2;
      context.setLineDash(index === 0 ? [] : [5, 4]);
      context.beginPath();

      let previousValue = null;
      for (const [pointIndex, values] of points.entries()) {
        const value = values[index];
        if (value !== null) {
          if (previousValue === null) context.moveTo(xAt(pointIndex), yAt(value));
          else context.lineTo(xAt(pointIndex), yAt(value));
        }
        previousValue = value;
      }
      context.stroke();

      for (const [pointIndex, values] of points.entries()) {
        const value = values[index];
        if (value === null) continue;
        const x = xAt(pointIndex);
        const y = yAt(value);
        if (index === 0) {
          context.beginPath();
          context.arc(x, y, 3, 0, Math.PI * 2);
          context.fill();
        } else {
          context.fillRect(x - 3, y - 3, 6, 6);
        }
      }
    }
  }

  chart.querySelector(".sample-chart-grid").hidden = false;
  const resize = new ResizeObserver(drawPlot);
  resize.observe(canvas);
}

const pagination = document.querySelector("[data-sample-pagination]");
const pageOutput = pagination.querySelector("[data-sample-page]");
const pageButtons = [...pagination.querySelectorAll("button")];

pagination.addEventListener("click", (event) => {
  const step = event.target.dataset.samplePageStep;
  if (!step) return;
  const page = Number(pageOutput.dataset.samplePage) + Number(step);
  pageOutput.dataset.samplePage = String(page);
  pageOutput.value = `Página ${page} de 3`;
  pageButtons[0].disabled = page === 1;
  pageButtons[1].disabled = page === 3;
  if (event.target.disabled) {
    pageButtons.find((button) => !button.disabled).focus();
  }
});

document.addEventListener("click", (event) => {
  const messageButton = event.target.closest("[data-sample-message]");
  if (messageButton) {
    messageButton.closest(".sample-stage").querySelector(".sample-response").textContent =
      messageButton.dataset.sampleMessage;
  }

  const dayButton = event.target.closest("[data-sample-step]");
  if (dayButton) {
    const output = dayButton.closest(".sample-row").querySelector("[data-sample-date]");
    const date = new Date(output.dataset.sampleDate);
    date.setUTCDate(date.getUTCDate() + Number(dayButton.dataset.sampleStep));
    output.dataset.sampleDate = date.toISOString();
    output.value = sampleDateFormat.format(date);
  }
});
