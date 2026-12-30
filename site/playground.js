const log = document.querySelector("[data-log]");
const total = document.querySelector("[data-total]");
const after = document.querySelector("[data-after]");
const buttons = document.querySelectorAll("[data-run]");
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

// Never show a real key on screen, even a throwaway one.
const SECRET = /^(access_token|refresh_token|identity_assertion|claim_token)$/;
function hide(value) {
  if (Array.isArray(value)) return value.map(hide);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) =>
      [k, SECRET.test(k) && typeof v === "string" ? `${v.slice(0, 10)}… (hidden)` : hide(v)]));
  }
  return value;
}

function show(data) {
  if (typeof data === "string") return data.split("\n").slice(0, 8).join("\n") + "\n…";
  return JSON.stringify(hide(data), null, 2);
}

function row(step) {
  const li = document.createElement("li");
  li.className = step.status < 400 ? "ok" : "no";
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  for (const [cls, text] of [
    ["pg-status", step.status],
    ["pg-path", `${step.method} ${step.path}`],
    ["pg-note", step.note],
    ["pg-ms", `${step.ms < 1 ? step.ms.toFixed(1) : Math.round(step.ms)} ms`],
  ]) {
    const span = document.createElement("span");
    span.className = cls;
    span.textContent = text;
    summary.append(span);
  }
  const pre = document.createElement("pre");
  pre.textContent = show(step.data);
  details.append(summary, pre);
  li.append(details);
  return li;
}

const wait = (ms) => new Promise((done) => setTimeout(done, calm ? 0 : ms));

async function run() {
  buttons.forEach((b) => (b.disabled = true));
  after.hidden = true;
  log.replaceChildren();
  total.textContent = "";
  try {
    const { runAgent } = await import("/playground/cante.js");
    let ms = 0;
    for await (const step of runAgent(location.origin)) {
      ms += step.ms;
      log.append(row(step));
      total.textContent = `${Math.round(ms)} ms of work`;
      await wait(380);
    }
    after.hidden = false;
  } catch (error) {
    const li = document.createElement("li");
    li.className = "no";
    li.textContent = "Something broke in the playground. Try reloading.";
    log.append(li);
    console.error(error);
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}

buttons.forEach((b) => b.addEventListener("click", run));
