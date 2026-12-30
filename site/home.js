// Home page: copy buttons, the sign-up replay and fade-ins. Everything works without it.
const stillPage = matchMedia("(prefers-reduced-motion: reduce)").matches;

for (const button of document.querySelectorAll("[data-copy-text]")) {
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copyText);
      button.textContent = "Copied";
    } catch {
      button.textContent = "Select it";
    }
    setTimeout(() => (button.textContent = "Copy"), 2000);
  });
}

// Plays the recorded sign-up one request at a time once it scrolls into view.
const terminal = document.querySelector("[data-replay]");
const again = document.querySelector("[data-replay-again]");
if (terminal && !stillPage && "IntersectionObserver" in window) {
  const steps = [...terminal.querySelectorAll("[data-step]")];
  const done = terminal.querySelector("[data-done]");
  let timers = [];

  const play = () => {
    timers.forEach(clearTimeout);
    timers = [];
    terminal.classList.add("is-playing");
    [...steps, done].forEach((el) => el.classList.remove("is-shown"));
    again.hidden = true;
    steps.forEach((step, i) => timers.push(setTimeout(() => step.classList.add("is-shown"), 400 + i * 700)));
    timers.push(setTimeout(() => {
      done.classList.add("is-shown");
      again.hidden = false;
    }, 400 + steps.length * 700));
  };

  terminal.classList.add("is-playing");
  new IntersectionObserver((entries, observer) => {
    if (!entries[0].isIntersecting) return;
    observer.disconnect();
    play();
  }, { threshold: 0.4 }).observe(terminal);
  again.addEventListener("click", play);
}

if (!stillPage && "IntersectionObserver" in window) {
  const watcher = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add("is-visible");
      watcher.unobserve(entry.target);
    }
  }, { threshold: 0.12 });
  for (const section of document.querySelectorAll(".reveal")) {
    section.classList.add("will-reveal");
    watcher.observe(section);
  }
}

// The ad plays muted on its own. The button restarts it with sound, then toggles it.
const film = document.querySelector("[data-film]");
const sound = document.querySelector("[data-film-sound]");
if (film && sound) {
  if (stillPage) {
    film.removeAttribute("autoplay");
    film.pause();
  }
  sound.addEventListener("click", () => {
    if (film.muted || film.paused) {
      film.muted = false;
      film.currentTime = 0;
      film.play();
      sound.textContent = "Mute";
      sound.setAttribute("aria-label", "Mute");
    } else {
      film.muted = true;
      sound.textContent = "Play with sound";
      sound.setAttribute("aria-label", "Play with sound");
    }
  });
}
