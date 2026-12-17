## Related issue
<!-- Use `Refs #123`, not `Closes #123`: `dev` is the default branch, so `Closes` would close the issue on merge, before DoD verification. The operator closes it after DoD. -->
Refs #

## Outcome / scope of changes
<!-- What does this PR deliver? What is explicitly out of scope? -->

## Acceptance criteria
<!-- Refer to the relevant criteria in the issue. Avoid duplicating the entire issue. -->
- [ ] Applicable acceptance criteria have been verified.

## Implementer verification
<!-- Record actual command results. Never check off or mark PASS for a check you did not run. -->
| Check | Result (PASS / FAIL / NOT RUN / N/A) | Command / notes |
| --- | --- | --- |
| Backend architecture tests | | |
| Frontend architecture tests | | |
| Monorepo architecture tests | | |
| Backend: lint, typecheck, build | | |
| Frontend: lint, typecheck, build | | |
| Unit / component tests | | |
| Integration / contract tests | | |
| E2E smoke tests | | |
| Security / accessibility (where applicable) | | |

## Risks and significant decisions
<!-- Migrations, secrets, permissions, compatibility, infrastructure changes, rollback. -->
- Risks:
- Rollback plan (if needed):
- ADR link (if architecture was changed):

## Ready for Review checklist
- [ ] The PR matches the linked issue; no unrelated refactoring was introduced.
- [ ] Changed behavior has appropriate tests.
- [ ] No secrets or unauthorized permissions have been introduced.
- [ ] Applicable architecture rules and public contracts have been checked.
- [ ] New shared backend logic, a new repository method or a new aggregate root is justified in the review notes, and the matching pinned record in `tests/architecture/api/pinned/` (`application-collaborators.json`, `repository-methods.json`, `aggregate-roots.json`) is updated with its reason (or not applicable).
- [ ] If a module's `contracts/index.ts` changed: the PR body says which existing contract was checked and why it was not extended (Backend §3, rule 8a), or not applicable.
- [ ] Failed and skipped checks are reported transparently.
- [ ] The PR targets `dev` (or an approved exception is documented).

<!-- Independent review, required CI checks, and merge approval are separate gates. -->
