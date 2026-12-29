"use client";

import { useState } from "react";

export function CopyPrompt({ prompt }: { prompt: string }) {
  const [status, setStatus] = useState("");
  return (
    <div className="prompt-block">
      <code>{prompt}</code>
      <button className="copy-button" type="button" onClick={async () => {
        try {
          await navigator.clipboard.writeText(prompt);
          setStatus("Copied");
        } catch {
          setStatus("Select and copy the prompt");
        }
      }}>{status === "Copied" ? "Copied" : status ? "Select and copy" : "Copy prompt"}</button>
      {status && <span className="sr-only" role="status">{status}</span>}
    </div>
  );
}

export function AgentButton({ prompt }: { prompt: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="primary" aria-expanded={open} aria-controls="agent-instructions"
        onClick={() => setOpen(!open)}>Log in with AI agent</button>
      {open && (
        <div className="panel" id="agent-instructions">
          <p>Paste this into an agent that can make HTTP requests. It creates its own limited account, not a browser session for you.</p>
          <CopyPrompt prompt={prompt} />
        </div>
      )}
    </>
  );
}
