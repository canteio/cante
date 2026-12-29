const installPrompt =
  "Read https://github.com/canteio/cante and its docs. Help me integrate Cante into my app as a separate restricted agent onboarding path, using my existing auth and data store. Ask before changing or deploying anything.";

for (const el of document.querySelectorAll("[data-install-prompt]")) el.textContent = installPrompt;
for (const button of document.querySelectorAll("[data-copy]")) {
  button.addEventListener("click", async () => {
    const status = button.parentElement.querySelector("[data-copy-status]");
    try {
      await navigator.clipboard.writeText(installPrompt);
      button.textContent = "Copied";
      if (status) status.textContent = "Developer prompt copied.";
    } catch {
      button.textContent = "Select and copy";
      if (status) status.textContent = "Clipboard unavailable. Select the prompt and copy manually.";
    }
  });
}
