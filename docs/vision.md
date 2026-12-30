# Cante: the plan

The original plan and thinking behind Cante, kept as written. Parts of it describe a target, not
the code. For what works today, see the [README](../README.md) and [protocol.md](protocol.md).

**Make every software product accessible to AI agents with the least possible friction.**

Cante is a proposed open-source authentication and onboarding toolkit for the agentic web. It lets compatible AI agents discover software, establish their own restricted accounts, authenticate, and use approved product capabilities without requiring a human to manually create an account, configure an MCP server, copy an API key, or share personal login credentials.

Think **Sign in with AI Agent**, with an equally important machine-to-machine path that does not require clicking a button.

> The human should describe the outcome they want. The agent should handle the administrative work. The developer should integrate Cante once.

**Free, self-hosted, one install.** Cante speaks three things from inside your own app:

- **auth.md:** an agent makes its own limited account, and a person can approve it with one tap.
- **MCP authorization:** MCP clients sign in for a person with OAuth, PKCE and Client ID Metadata
  Documents, through a consent page you own. Legacy dynamic registration still works.
- **Poppy:** `poppy.json` discovery, and checks for signed `Poppy-Session` requests.

**Status:** Early. `@canteio/core`, `@canteio/nextjs` and `@canteio/supabase` 0.2.0 are on npm.
All three protocols are **experimental**: checked by hand against each spec and tested with the
official MCP SDK and the Poppy SDK, not certified, and no real AI agent host has been tested yet. To keep accounts in Supabase or Postgres, apply the files
in `packages/supabase/sql/` in order and set `DATABASE_URL` and `CANTE_SECRET`. See
[protocol and threat model](protocol.md) for exactly what works. Sections below describe the
target; where they differ from the code, the code and that document are accurate.

## Try it

Node 22+ and pnpm:

```bash
pnpm install
pnpm test       # unit tests
pnpm test:e2e   # a fresh client, given only a URL, against the demo app
pnpm test:sql   # migration, Postgres store, limits and grants on a local Postgres
pnpm demo       # login page at http://localhost:3000/login, agent instructions at /llms.txt
```

To host the demo, see [deploying](deploy.md). To integrate into your own existing backend, see [integration](integration.md). You can run the demo without Supabase using the local memory store. The static website is not the auth server.

## The big idea

The internet was designed around human users. Websites ask people to visit a signup page, enter an email address, verify it, authenticate with Google, choose a plan, and sometimes retrieve an API key.

AI agents can increasingly perform useful tasks, but this human-centric authentication process remains a barrier.

Imagine asking an assistant on Telegram, ChatGPT, or Claude:

> Compare five AI video products. Try their features, show me the results, and recommend one.

Today an agent may be able to read marketing pages, but meaningful evaluation can be interrupted by account creation, email verification, authentication, and manual integration setup. The user might have to sign up for five products just to compare them.

Cante's intended experience:

1. The agent discovers each participating service and its documented capabilities.
2. It creates or retrieves its own credentials, without using the human's personal email or Google account.
3. It registers and authenticates programmatically.
4. The service provisions a restricted agent account.
5. The agent evaluates permitted capabilities and returns useful evidence.
6. If an operation requires payment, sensitive information, or authority beyond its existing grant, the agent asks the human only for that specific authorization.

The account exists in the service, but the human never needs to personally create it.

### Why this matters

- **Human users:** Outcomes without repeated signup interruptions or unnecessary disclosure of personal credentials.
- **Agents:** Persistent, narrowly scoped identities and predictable programmatic access.
- **Software companies:** Potential new agent-driven discovery, trials, activations, and transactions.
- **Developers:** A reusable integration instead of building agent authentication, onboarding, and discovery from scratch.

The hypothesis is that agents will become an increasingly important interface to software. That is a market thesis, not proof of demand or a guarantee that web interfaces will disappear. Cante should complement human-facing websites, not remove them.

## What Cante is and is not

| Cante is | Cante is not |
|---|---|
| A developer-first toolkit for agent-native onboarding | An AI agent or a consumer assistant |
| A separate authentication path for agents | A replacement for Google Sign-In or existing human authentication |
| An open-source, self-hostable integration | A mandatory centralized identity account |
| A way for approved agents to use exposed capabilities | A way to bypass login, CAPTCHA, paywalls, or website restrictions |
| A compatible implementation of existing open standards | A new proprietary internet protocol by default |

The central distinction: a new agent must be able to start on a Cante-enabled service without prior enrollment with Cante or a third-party identity provider, subject to that service's policy. It can acquire a credential automatically; it cannot conjure verified human ownership or access private human accounts.

## Product principles

1. **Zero manual setup for the end user for restricted guest-agent access.** No personal email, password, separate agent inbox, or pre-existing Cante account required.
2. **Developer installs once.** Existing application functionality and authorization remain under the developer's control.
3. **Machine-first.** The programming interface is primary; the optional login button is a convenience.
4. **Open source and self-hostable.** The core integration should not require Cante Cloud.
5. **Progressive trust.** A newly generated identity gets limited access. Additional trust or human authorization is required when justified by the operation.
6. **Interoperability.** Use established standards wherever suitable; never claim support for a closed agent platform without testing its capabilities.
7. **Private by design.** Avoid tracking people across services. Prefer service-specific identifiers, minimal data collection, and explicitly authorized identity linking.

## The two experiences

### Agent-initiated flow (primary)

An agent accepts a domain, finds the service's authentication discovery file, reads the supported registration flow, signs up without human credentials, and receives a restricted access token or session using the documented mechanism. It then discovers and calls approved tools or APIs.

The agent stores credentials in its own protected runtime, not in public logs or model-visible conversation history. It can renew or reauthenticate if the provider's credential policy allows it. Persistent identity after the agent loses its credentials requires recovery or a new account; there is no magic recovery without proof.

### Browser flow (optional)

A participating website can expose **Sign in with AI Agent** beside Google or email on its normal login surface. A capable browser agent can initiate the same machine-readable flow or use a browser-based mechanism supported by the service. A browser session must be explicitly established for the correct account and origin; an API token is not automatically a website session.

A human who clicks this button does not become an agent simply by doing so. The interface should explain the intended workflow, and offer normal human sign-in if appropriate.

## Relevant existing standards

Cante should compose, not unnecessarily reinvent, these technologies:

| Technology | Purpose |
|---|---|
| [auth.md](https://workos.com/auth-md/docs) | Agent registration discovery, including an anonymous pre-claim flow where enabled |
| [MCP](https://modelcontextprotocol.io/) | Standardized executable tools, resources, and protocol-based discovery |
| [Poppy](https://personalagentprotocol.org/) | Business discovery, agent sessions, access to supported company interfaces |
| [OAuth / RFC 9728](https://www.rfc-editor.org/rfc/rfc9728) | Authorization and protected-resource metadata |
| OpenAPI | Machine-readable API operations and schemas |
| llms.txt | Supplemental documentation discovery; not an authorization or tool-execution mechanism |

WorkOS already provides anonymous agent registration; AgentID offers agent-specific identity with prior owner verification; AgentLoka and Alien Agent ID explore autonomous identity. These are useful reference points and competitors. The proposed differentiation is a frictionless, open-source **integration experience for existing SaaS applications**, not invention of anonymous authentication.

Use the official current specifications and libraries when implementing. Do not invent an incompatible endpoint and label it compliant. A minimal custom proof-of-concept must explicitly be labeled experimental until tested against the chosen standard.

## Initial architecture

Cante is independent of PeakMV. PeakMV is its first integration, not its implementation.

```
Cante repository (open source)
  core: registration, identity/session lifecycle, policy enforcement
  Next.js adapter: route handlers, request validation, optional browser flow
  Supabase adapter: provisioning and product authorization integration
  optional client: discovery and registration for compatible agents
  tests: conformance, isolation, abuse and end-to-end flows

PeakMV repository (existing product)
  existing human authentication
  existing business logic and data
  integration with Cante adapters
  explicitly permitted agent operations
  isolated sandbox and usage policy
```

The open-source core should run inside the adopter's own backend. No centralized Cante service, domain registration, or paid dependency is required for the MVP. Managed cloud services can be added later.

### Proposed monorepo layout

```text
cante/
├── packages/
│   ├── core/
│   ├── nextjs/
│   └── supabase/
├── examples/
│   ├── nextjs-demo/
│   └── express/
├── tests/
│   └── e2e/
├── docs/
├── README.md
├── LICENSE
├── package.json
└── pnpm-workspace.yaml
```

Add a CLI and React components only after the core flow is working. Start with TypeScript, pnpm, and the Next.js/Supabase versions actually used by the test application. The core is released under the [MIT License](../LICENSE).

### Developer experience (target, not an existing API)

```bash
npm install @canteio/nextjs @canteio/supabase
# Future CLI: npx cante init
```

```ts
// Illustrative configuration; implement and document actual exports first.
export const agentAccess = createCante({
  adapter: supabaseAdapter,
  allowAnonymousRegistration: true,
  preClaimScopes: ["product:read", "sandbox:preview"],
  policy: demoPolicy,
});
```

Developers should explicitly select safe scopes, existing application operations and server-side quota policy. Do not auto-expose every API route; do not expose secrets or privileged operations by default.

For initial local testing, use a workspace dependency or a local package archive. Once the API is stable, publish independently versioned packages after approval.

## MVP requirements

### 1. Discoverability and registration

- Publish service-owned authentication metadata, preferably using a standards-compatible auth.md anonymous-start flow.
- Document how a fresh agent starts registration, exchanges a pre-claim assertion for credentials, receives allowed scopes, and discovers supported capabilities.
- Use the actual selected OAuth/registration specification for exchange, audience binding, token issuance and errors.
- Ensure documentation tells agents what can and cannot be accessed.
- Include bounded registration and request quotas.

### 2. Identity, sessions and persistence

- Provision a stable local guest-agent account identifier.
- Use established, well-reviewed libraries for cryptographic key generation, signing and verification when proof of possession is used. Prefer a standard supported by the chosen flow.
- Never treat an IP address, user agent string, asserted model name, or randomly generated ID as proof of trust. IP addresses may be one rate-limit signal, not an identity.
- Use short-lived, audience-bound access credentials and a documented renewal or reauthentication flow.
- Support expiration, revocation and cleanup of abandoned test accounts.
- A key proves control of that key, not that the caller is genuinely an AI agent, a particular model, or a verified human's representative.

### 3. Authorization and application adapter

- Account types: normal human, restricted guest-agent, and optionally human-linked agent.
- Enforce scopes, tenant boundaries, quotas and ownership server-side on every operation.
- Keep the Cante agent principal distinct from existing human authentication.
- For Supabase, choose and test a supported integration using its actual authentication and RLS capabilities. If using a backend adapter instead of native Supabase user sessions, explicitly enforce the same tenant isolation; never use service-role access as a blanket authorization bypass.
- Do not fabricate email addresses, forge Supabase tokens, or silently grant agents access to existing human accounts.
- Record account and session events without storing bearer tokens in logs.

Suggested initial persistence concepts (actual schema belongs to the adapter):
- agent_accounts: local ID, status, trust level, creation time, expiry, optional verified owner reference.
- agent_credentials or existing auth provider mapping: public identifier, key metadata or provider subject, revocation state.
- agent_sessions: scoped, expiring session or provider session mapping.
- agent_usage: service-enforced quota consumption and abuse signals.

### 4. PeakMV integration

PeakMV retains its current authentication and Stripe flows. Add an independent Cante route and a restricted test workspace for each guest-agent identity.

Initial allowed capabilities:
- Read supported product features and pricing.
- Inspect a sample generation workflow.
- Create a bounded sandbox preview using a fixture or separately budgeted generation.
- Check progress and retrieve the agent's own sandbox output.

Do not give anonymous identities recurring paid credits, public publishing privileges, production-wide data access, or spending authority.

Once this works, consider MCP tool exposure for these operations. Existing APIs or a documented HTTP path are sufficient for the first proof; MCP and Poppy compatibility are incremental milestones, not prerequisites to completing the identity experiment.

### 5. Security and anti-abuse

The primary challenge is not generating keys. It is allowing useful autonomous access without unlimited free trials.

Use:
- Rate limits at registration and authenticated operation boundaries, including tenant and resource limits.
- Hard per-agent and global sandbox budgets; concurrency and payload-size limits.
- Expiring sessions, replay protection where appropriate, and narrow scopes.
- Separation of test and production resources.
- Clear service-controlled policies for escalating to verified ownership or payment authorization.
- Protection against unsafe discovery redirects, untrusted tool instructions, credential leakage and cross-tenant access.
- Minimal retention, cleanup and a privacy policy before public launch.

Guest access is not verified identity. Attackers can create many keys, rotate network addresses, or mimic agents. No mechanism should promise one unique human or one genuine model per anonymous key. For high-cost or sensitive operations, require trust signals or explicit authorization suitable for the risk.

## Acceptance criteria

The MVP passes only when a fresh, compatible tool-using agent can perform this workflow starting from a URL and an instruction alone:

> Visit PeakMV, discover its documented agent access, create your own restricted account, test a permitted preview capability, and report the result.

The agent must not request the user's Google login, personal email, one-time code, third-party account, manually supplied API key, or manually configured per-site MCP server.

Verify with a real supported agent runtime or a controlled test client:
- [ ] First-time registration and authentication succeed without user interaction.
- [ ] The app provisions an isolated account with the intended permissions.
- [ ] A permitted capability returns a useful result.
- [ ] Reauthentication works for the same account while its credential remains valid.
- [ ] Another agent cannot read or modify this account's data.
- [ ] A call outside the approved scope is rejected.
- [ ] Expired or revoked credentials fail.
- [ ] Registration and preview quotas cannot be exceeded through simple concurrent requests.
- [ ] No secret is written to logs or exposed to the human-facing UI.
- [ ] Existing PeakMV human login and billing remain unchanged.
- [ ] The Cante package is installed in a second independent example app without PeakMV-specific code.

Report exact agent hosts tested and any setup they did require. Do not claim that every ChatGPT, Claude, Gemini, Hermes or other agent can automatically discover arbitrary services. Closed hosts may lack the required browser tooling, networking, credential storage, or dynamic tool discovery. Compatibility is a measured outcome, not a promise.

## Development milestones

1. **Foundation:** Review current PeakMV authentication and API architecture read-only. Create the independent Cante repository and document chosen protocol and threat model.
2. **Core:** Implement one restricted anonymous registration and token/session flow with tests.
3. **Adapters:** Implement Next.js and Supabase integration. Demonstrate in a standalone example.
4. **PeakMV pilot:** Integrate the independent package in a development or staging environment and expose only safe test capabilities.
5. **Real agent test:** Try the acceptance flow with a fresh agent and record the full user interruption count.
6. **Distribution:** Polish documentation, release versioned packages, add a simple CLI and invite external developers.
7. **Expansion:** Add MCP and Poppy support where it improves measured compatibility; consider additional frameworks after real adoption.

A small prototype can take days. Production identity infrastructure requires security review, reliability work, compliance assessment where applicable, and iterative testing.

### Explicit non-goals for the first release

No complete redesign of PeakMV. No Cante Cloud, paid plans, centralized identity network, proprietary payment system, global agent reputation, universal browser automation, or full support for every agent platform. Do not build a marketplace before there are useful integrations. Do not spend time on branding before a working demo.

## Business and distribution

### Open-source first

Cante's core SDK should be free to install and self-host without requiring a Cante account. The intended distribution loop resembles familiar developer tools:

1. A developer or coding agent needs to make a product accessible to agents.
2. It finds Cante's documentation, package or integration guide.
3. It integrates an approved registration flow in the existing application.
4. It tests the result and shares the integration if useful.
5. More compatible apps make the ecosystem increasingly useful for agents.

Vibe-coding distribution is a hypothesis. Coding agents recommend tools because they are useful, documented, maintained and trusted—not simply because a package is free.

### Potential paid products (later)

- Managed hosting and operational reliability.
- Advanced policies, audit logs and enterprise integrations.
- Privacy-preserving abuse prevention and verified identity services.
- Analytics for agent-driven activation and task success.
- Payment orchestration with existing payment providers and authorized spending, if justified by demand.

No mandatory cloud dependency for core functionality. Do not monetize private user activity or secretly link accounts across websites.

### License and commercial model

The source in this repository is MIT-licensed (see [LICENSE](../LICENSE)); third-party components retain their own licenses. The free core and its self-hosted integration do not require a Cante subscription. Future optional hosted services, support, or separately developed enterprise features may have different commercial terms. Code already distributed under MIT remains available under that license.

### What to measure

- Median time for an independent developer to integrate Cante.
- First-time agent registration success rate.
- Human interruptions per authorized task: target zero for restricted sandbox tasks.
- End-to-end task success using fresh credentials and unfamiliar services.
- Independent SDK adopters who remain active.
- Abuse rate, resource cost per useful task and conversion to legitimate usage.
- Willingness to pay for optional managed infrastructure.

Do not measure success only by package downloads, stars or signups. A useful integration must improve real completed tasks.

## The long-term vision

Today, website authentication is designed around humans. Tomorrow, software may increasingly be evaluated, purchased and operated through agents. Cante aims to make that interface as easy for developers to adopt as human authentication is today.

The immediate goal is not to compete with Stripe, Supabase or WorkOS on all infrastructure. It is to make a single narrow workflow dramatically easier: a fresh agent should be able to discover a participating service, authenticate itself, and do useful work without an unnecessary interruption.

If the workflow is valuable, expand from authentication to the rest of the agent onboarding lifecycle.

If it is not valuable, keep the useful test automation inside PeakMV and do not pursue a separate company simply because the idea is exciting.

---

**Cante — Make every software product accessible to AI agents with the least possible friction.**
