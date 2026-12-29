// The one prompt people paste into their agent. Change it here and every page picks it up.
const prompt =
  "Set up Cante for me. Read https://github.com/canteio/cante, add \"Log in with AI agent\" " +
  "to my app the way its docs describe, and show me the approval code when it asks for one.";

for (const el of document.querySelectorAll("[data-prompt]")) el.textContent = prompt;

for (const button of document.querySelectorAll("[data-copy]")) {
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      button.textContent = "Copied";
    } catch {
      button.textContent = "Select and copy";
    }
  });
}

const reveal = document.querySelector("[data-reveal]");
if (reveal) {
  reveal.addEventListener("click", () => {
    document.querySelector("[data-panel]").hidden = false;
    reveal.hidden = true;
  });
}
