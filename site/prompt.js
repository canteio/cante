const installPrompt =
  "Read https://github.com/canteio/cante and its docs. Help me integrate Cante into my app as a separate restricted agent onboarding path, using my existing auth and data store. Ask before changing or deploying anything.";

for (const el of document.querySelectorAll("[data-install-prompt]")) el.textContent = installPrompt;
for (const button of document.querySelectorAll("[data-copy]")) {
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(installPrompt);
      button.textContent = "Copied";
    } catch {
      button.textContent = "Select and copy";
    }
  });
}
