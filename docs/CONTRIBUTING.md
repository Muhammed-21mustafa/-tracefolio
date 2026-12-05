# Contributing

Start with [agent instructions](../AGENTS.md) and [status](STATUS.md).

## Development workflow

Use the locally verified versions in [status](STATUS.md). Run `npm ci --ignore-scripts`, `npm run typecheck`, `npm run lint`, `npm test` and `npm run test:package`. Keep optional platform binaries enabled for the development tools. Update the package inventory test when adding runtime assets.

Use strict types, explicit errors and validation at process, file and tool boundaries. Prefer shared application behavior and small changes that prove one requirement. Use synthetic fixtures with documented rights. Keep private documents, indexes and secrets out of commits and issue reports.

For review, reference the requirement, describe observable behavior, list checks and OS coverage, and identify remaining risks. Update related docs and decision records. Follow semantic versioning and record user-visible changes before release. Request approval for material contract or dependency changes and separately for pushing or publishing.
