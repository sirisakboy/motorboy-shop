# RCMB Shop AI GitHub Maintenance Plan

> Status: planned / not enabled in production.
> Working branch: `feat/rcmb-github-maintenance-tools` in `sirisakboy/motorboy-shop`.
> Website maintenance target branch: `rcmb-shop` in `sirisakboy/motorboy-ai-auto-api-trading`.
> Production branch: `main` (must remain unchanged by the maintenance agent).

## 1. Goal

Allow the shop AI to inspect, diagnose, improve, and maintain the website repository from the shop workflow without repeatedly asking for permission for routine, in-scope code maintenance.

The agent must be able to investigate deeply, including security weaknesses and unexpected API usage. Security controls must provide containment and traceability, not prevent legitimate testing or hide findings.

The shop UI and normal shop workflows must remain unchanged during this integration unless a separately reviewed UI task is approved.

## 2. Repository and branch boundary

- GitHub repository is fixed to `sirisakboy/motorboy-ai-auto-api-trading`.
- Writable branch is fixed to `rcmb-shop`.
- Reads, writes, commits, and pushes are restricted to that repository and branch.
- The agent must never switch the target to `main`, create a production release, merge a PR, or deploy production.
- Enforce the same restriction in both application code and the GitHub token's repository/permission scope.
- Use optimistic concurrency (expected file SHA) for updates so concurrent changes are not silently overwritten.
- No arbitrary shell execution or unrestricted GitHub API proxy is included in the first release.

## 3. Agent capabilities

### Allowed without repeated per-file approval

- List and read repository files within the configured repository.
- Search and analyze source, tests, configuration, dependencies, and CI results.
- Identify bugs, security weaknesses, API misuse, suspicious request patterns, and technical debt.
- Propose and implement in-scope fixes directly on `rcmb-shop`.
- Add or update tests and documentation.
- Commit and push changes to `rcmb-shop`.
- Run repository CI and inspect failed job logs.
- Iterate on fixes until checks pass or a documented blocker remains.

### Explicitly out of scope

- Writing to `main` or any branch other than `rcmb-shop`.
- Merge, release, production deployment, or production configuration changes.
- Reading or returning secrets, private keys, tokens, customer credentials, or private customer records.
- Arbitrary command execution, unrestricted network access, destructive repository operations, or deleting repository content through the initial toolset.
- Changing the shop UI without a separately scoped task.

## 4. Security and audit plan

The goal is to discover real weaknesses while keeping the blast radius bounded.

### Request/API audit

Record, where available:
- timestamp and request/correlation ID;
- route and HTTP method;
- source IP or trusted edge-derived client address;
- User-Agent and origin/referer (as untrusted metadata);
- authenticated maintenance identity / authorization decision;
- tool name, repository, branch, target path, operation;
- response status, duration, and error category.

Never record Authorization headers, raw tokens, API keys, secret values, full customer payloads, or private source content in routine access logs. Apply retention limits and restrict audit-log access.

Treat forwarded IP headers as untrusted unless supplied by a trusted Cloudflare edge mechanism. Do not claim attribution to a human solely from IP or User-Agent.

### Git audit

For each write operation, record:
- request ID and actor identity;
- repository and fixed branch;
- file path and operation type;
- previous and resulting blob SHA;
- commit SHA and commit URL;
- CI run identifiers and outcomes.

Avoid duplicating full file contents in audit logs. Commit history and GitHub audit events are complementary evidence.

### Security testing

Include:
- authorization and branch-boundary tests;
- path traversal and encoded-path tests;
- prompt-injection and tool-argument validation tests;
- secret-exposure and log-redaction tests;
- API abuse/rate-limit and anomaly tests;
- dependency, static-analysis, and secret scanning;
- regression tests for existing shop workflows.

Do not silently suppress findings to make CI green. Classify findings by severity, document accepted risks, and keep failing checks visible.

### Anomaly detection

Detect unusual request volume, repeated denied operations, unexpected origin patterns, invalid branch/repository targets, unusual write bursts, and repeated tool failures. Alerting should include enough metadata to investigate without exposing secrets or customer data.

## 5. Runtime integration architecture

Shop chat and vision use Gemini through the server-side `GEMINI_API_KEY` when configured, then fall back to Local-0.1 on Cloudflare Pages Functions and Express. Workers AI is reserved for the separate Whisper speech-to-text route used by Notebook and Android live speech input on Cloudflare. The GitHub maintenance tools are not yet wired into the shop runtime.

The next implementation task is a server-side tool adapter that:
1. receives a structured tool request from the model;
2. validates tool name and arguments against a strict schema;
3. binds repository and branch server-side (never from model/user arguments);
4. performs only the approved GitHub operation;
5. returns bounded, sanitized tool output to the model;
6. emits an audit event for allow and deny outcomes;
7. preserves the existing chat response/streaming behavior for ordinary shop conversations.

Keep GitHub credentials exclusively in encrypted server-side secrets. Never expose credentials to browser JavaScript, WebView storage, prompts, tool output, logs, or client responses.

Avoid duplicating the GitHub tool implementation between MotorBoy-Studio and the Shop runtime. Before implementation, choose and document one authoritative server-side tool service or one Shop-local adapter.

## 6. Rollout sequence

- [ ] Confirm the canonical GitHub tool implementation and API contract.
- [ ] Implement the Shop server-side runtime adapter without changing UI.
- [ ] Add schema validation, fixed repository/branch binding, and bounded output.
- [ ] Add request/Git audit events with secret redaction.
- [ ] Add authorization, path, branch-boundary, abuse, and regression tests.
- [ ] Configure a fine-grained GitHub credential limited to the target repository and required Contents permissions; store it as an encrypted server-side secret.
- [ ] Run CI on the feature branch and inspect all failed jobs.
- [ ] Test read-only operations first.
- [ ] Test controlled file updates and commit creation on `rcmb-shop`.
- [ ] Verify that attempts to target `main`, another repository, protected paths, or secrets are rejected and audited.
- [ ] Verify production remains on `main` and no feature-branch deployment is triggered.
- [ ] Keep the feature disabled until the end-to-end tests and required repository rules are verified.
- [ ] Only after explicit owner review, prepare a PR for manual review; never auto-merge or auto-deploy.

## 7. Current verified state

- The Shop integration branch `feat/rcmb-github-maintenance-tools` exists.
- Shop chat/vision use Gemini with the server-side `GEMINI_API_KEY` → Local-0.1 fallback on Cloudflare Pages Functions and Express; Workers AI is used only by the separate Whisper speech-to-text route (Notebook/Android input) on Cloudflare. A GitHub tool adapter has not yet been implemented.
- The Shop deployment documentation states that public API routes are generally unauthenticated and rely on per-IP rate limiting. The maintenance capability must therefore have its own strong server-side authorization boundary; it must not inherit public-chat access.
- A pricing-service authorization helper exists in the codebase, but it is scoped to pricing service calls and must not be assumed to authorize GitHub maintenance.
- No GitHub maintenance token has been configured as a Shop server secret.
- No end-to-end maintenance write has been performed.
- No production deployment, merge to `main`, or UI change is authorized by this plan.

## 8. Resume checklist

When development resumes, start by inspecting the current chat stream/tool-call implementation and the latest branch state. Then implement the smallest server-side adapter slice, add tests, run CI, and inspect the diff. Do not skip directly to enabling writes.

