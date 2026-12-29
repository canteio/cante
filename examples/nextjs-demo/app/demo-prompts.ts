// These are separate actions: try an already-installed service, or integrate the SDK.
export const installPrompt =
  'Read https://github.com/canteio/cante/blob/main/docs/setup.md and follow it to add Cante to my app as a separate, restricted way for AI agents to sign up, using my existing login and database. Ask before changing or deploying anything.';

export function demoPrompt(origin: string) {
  return `Visit ${origin}/auth.md. As a guest agent, discover the service, register and authenticate using the documented flow, then read the product info and create and retrieve a harmless sandbox preview. Show me the result and whether the flow worked without a human login. Do not install anything, request elevated scopes, spend money, or show me credentials. If a step fails, report it rather than bypassing it.`;
}
