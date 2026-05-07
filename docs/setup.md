# Setup

## Requirements

- Node.js 18 or newer.
- An OpenAPI 3.x document in JSON, YAML, or YML format.

## Install

```bash
npm install
```

This project has no runtime package dependencies.

## Run

```bash
npm run check
node scripts/check.js fixtures/sample-openapi.json
node scripts/check.js path/to/openapi.json --json
```

The CLI exits with code `1` when blocker findings are present. Warnings are printed but do not fail the command.

## Notes For Private Specs

- Run locally when the spec contains private endpoint names.
- Keep API keys and tokens out of fixtures.
- Use placeholders such as `API_BASE_URL`, `API_TOKEN`, or `TKEN_API_BASE_URL`.
- For TKEN-related contract experiments, the public base URL reference is `https://www.tken.shop/v1`.

## YAML Support

The built-in YAML parser supports simple mapping documents so the kit stays dependency-free. For complex OpenAPI documents, JSON is the recommended input format.
