"use client";

import { useState } from "react";

export function AgentButton({ prompt }: { prompt: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  return (
    <>
      <button className="primary" aria-expanded={open} onClick={() => setOpen(!open)}>
        Sign in with AI Agent
      </button>
      {open && (
        <div className="panel">
          <p>Paste this to your agent. It creates its own restricted account.</p>
          <code>{prompt}</code>
          <button
            onClick={() =>
              navigator.clipboard.writeText(prompt).then(
                () => setCopied(true),
                () => setCopied(false),
              )
            }
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      )}
    </>
  );
}
