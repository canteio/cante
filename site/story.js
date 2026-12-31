// The "people vs agents" login scene on the home page.
// Scroll drives it. Without JS, or with reduced motion, both panels just show finished.
const track = document.querySelector("[data-story]");
const calm = matchMedia("(prefers-reduced-motion: reduce)");

if (track && !calm.matches) {
  const $ = (name) => track.querySelector(`[data-${name}]`);
  const email = $("email");
  const password = $("password");
  const warning = $("warning");
  const robot = $("robot");
  const code = $("code");
  const codeRow = $("code-row");
  const human = $("human");
  const agent = $("agent");
  const lines = [...track.querySelectorAll("[data-line]")];
  const count = $("count");
  const caption = $("caption");
  const signed = $("signed");

  const emailText = email.textContent;
  const codeText = code.textContent;
  const between = (p, from, to) => Math.min(1, Math.max(0, (p - from) / (to - from)));
  const typed = (text, t) => text.slice(0, Math.round(text.length * t));

  track.classList.add("is-live");
  let queued = false;

  function draw() {
    queued = false;
    const box = track.getBoundingClientRect();
    const p = between(-box.top, 0, box.height - innerHeight);

    // People: type the email, fight the password rules, prove you're human, wait for the code.
    const h = between(p, 0, 0.5);
    email.textContent = typed(emailText, between(h, 0, 0.2)) || "\u00a0";
    password.textContent = "•".repeat(Math.round(12 * between(h, 0.2, 0.4))) || "\u00a0";
    warning.hidden = !(h > 0.3 && h < 0.45);
    robot.checked = h > 0.55;
    codeRow.classList.toggle("is-shown", h > 0.65);
    code.textContent = typed(codeText, between(h, 0.7, 0.95)) || "\u00a0";

    // Swap to the agent.
    const swap = between(p, 0.5, 0.62);
    human.style.opacity = 1 - swap;
    human.style.transform = `scale(${1 - swap * 0.06})`;
    agent.style.opacity = swap;
    agent.style.transform = `translateY(${(1 - swap) * 16}px)`;

    const a = between(p, 0.62, 0.84);
    lines.forEach((line, i) => line.classList.toggle("is-shown", a > i / lines.length));
    const done = a >= 1;
    signed.classList.toggle("is-shown", done);

    if (swap < 0.5) caption.textContent = "This is how people sign in.";
    else caption.textContent = done ? "That's it. The agent is in." : "This is how agents sign in with Cante.";

    // Count what a person has to do: pick email, type it, type a password, fix it, tick the box,
    // open the inbox, type the code. The agent needs none of it.
    const chores = [0, 0.2, 0.4, 0.45, 0.55, 0.65, 0.95].filter((at) => h > at).length;
    count.textContent = swap < 0.5
      ? `Things a person does: ${chores}`
      : `Things a person does: 0. Requests: ${Math.min(4, Math.ceil(a * 4))}`;
  }

  const ask = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(draw);
  };
  addEventListener("scroll", ask, { passive: true });
  addEventListener("resize", ask);
  draw();
}
