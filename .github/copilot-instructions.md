# Copilot instructions

This repository is a frontend take-home assignment for a shared HighLevel sales pipeline. Keep changes focused on a small, usable, reliable Opportunities Workspace; do not expand beyond the assignment.

Before implementing a feature, consult:

- [Product requirements](../docs/PRODUCT_REQUIREMENTS.md) for user needs, scope, workflows, and design direction.
- [Architecture](../docs/ARCHITECTURE.md) for planned technical boundaries and simulation behavior.
- [Acceptance criteria](../docs/ACCEPTANCE_CRITERIA.md) for the completion checklist.

Working rules:

- Treat the requirements document as the product source of truth. Preserve the distinction between mandatory requirements and proposed enhancements.
- Describe planned behavior as planned; never claim it is implemented unless it works.
- Keep TypeScript strict. Do not suppress TypeScript or lint errors, or add `any` without a documented necessity.
- Separate UI, pure business logic, and fake API behavior. Keep committed server data distinct from local pending intentions; detect conflicts rather than silently overwriting.
- Optimize for 50,000 deals, accessible keyboard use, and reliable single and bulk updates. Keep selection ID-based and background updates non-disruptive.
- Use semantic, accessible HTML and visible focus. Favor clear enterprise CRM workflows over decorative UI or unrelated features.
- Add dependencies only when they serve a concrete need. Do not add a real backend, authentication, a Kanban view, or unrelated CRM features.
- Run the relevant validation after changes. Never commit or push unless explicitly asked.
