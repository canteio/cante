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
  const clock = $("clock");
  const caption = $("caption");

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
    caption.textContent = swap < 0.5 ? "This is how people sign in." : "This is how agents sign in with Cante.";

    const a = between(p, 0.62, 0.92);
    lines.forEach((line, i) => line.classList.toggle("is-shown", a > i / lines.length));

    // The clock crawls for people and barely moves for the agent.
    if (swap < 0.5) {
      const seconds = Math.round(h * 134);
      clock.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    } else {
      clock.textContent = `${(a * 0.4).toFixed(1)} s`;
    }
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
