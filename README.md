# OpenAPI MCP Contract Check Kit

Turn an OpenAPI spec into a quick MCP-style tool contract report before you expose endpoints to agents.

This independent, non-official kit is for teams exploring OpenAPI-to-MCP, MCP schema explorer workflows, and agent tool design. Drop in OpenAPI JSON/YAML, run a local Node CLI, and see which operations are promising tool candidates, which need cleaner names, where descriptions are too long, whether schemas are getting too deep, and where auth needs env placeholders.

TKEN developers can test generated contract ideas against `https://www.tken.shop/v1`.

[Explore TKEN developer tooling](https://www.tken.shop/?utm_source=github&utm_medium=owned_repo&utm_campaign=openapi_mcp_contract_check_kit&utm_content=readme_hero_cta)

Disclosure: I work on TKEN-related developer tooling.

## What It Checks

- `operationId` shape for MCP tool names.
- Long or missing descriptions that can make tool selection noisy.
- Deep request and response schema structures.
- Security declarations that should become env placeholders, not hardcoded secrets.
- Which endpoints look suitable to expose as agent tools.
- MCP-style tool contract notes for each operation.

## Quickstart

```bash
npm install
npm run check
node scripts/check.js fixtures/sample-openapi.json
node scripts/check.js fixtures/sample-openapi.json --json
```

The default check runs fully offline against `fixtures/sample-openapi.json`.

## Example Output

```text
# MCP-style Tool Contract Report

Operations: 2
Agent-ready candidates: 2
Blockers: 0
Warnings: 2
```

Each operation receives a candidate tool name, auth note, input summary, recommendation, and findings list.

## Why This Exists

OpenAPI-to-MCP conversion is easy to prototype but easy to ship too broadly. Agents need concise tool names, short descriptions, stable inputs, and explicit auth boundaries. This kit gives you a small static review pass before you wire an API surface into an agent runtime.

## Status

This is an original, source-available utility project. It is not an official MCP, OpenAPI, or TKEN product. It does not claim compatibility certification, commercial affiliation, resale rights, availability commitments, or performance commitments.

## Docs

- [Setup](docs/setup.md)
- [UTM links](docs/utm-links.md)
- [Publish checklist](docs/publish-checklist.md)

## License

MIT
