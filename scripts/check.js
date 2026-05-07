#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const argv = process.argv.slice(2);
const inputPath = argv.find((arg) => !arg.startsWith("-"));
const asJson = argv.includes("--json");

if (!inputPath) {
  console.error("Usage: openapi-mcp-contract-check <openapi.json|openapi.yaml> [--json]");
  process.exit(2);
}

const resolvedPath = path.resolve(inputPath);
let raw;

try {
  raw = fs.readFileSync(resolvedPath, "utf8");
} catch (error) {
  console.error(`Could not read ${resolvedPath}: ${error.message}`);
  process.exit(2);
}

let spec;

try {
  spec = parseSpec(raw, resolvedPath);
} catch (error) {
  console.error(`Could not parse ${resolvedPath}: ${error.message}`);
  process.exit(2);
}

const report = buildReport(spec, resolvedPath);

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  printMarkdown(report);
}

process.exit(report.summary.blockers > 0 ? 1 : 0);

function parseSpec(source, filePath) {
  if (filePath.endsWith(".json")) {
    return JSON.parse(source);
  }

  if (filePath.endsWith(".yaml") || filePath.endsWith(".yml")) {
    return parseSimpleYaml(source);
  }

  try {
    return JSON.parse(source);
  } catch {
    return parseSimpleYaml(source);
  }
}

function parseSimpleYaml(source) {
  const lines = source.replace(/\t/g, "  ").split(/\r?\n/);
  const root = {};
  const stack = [{ indent: -1, value: root }];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const indent = rawLine.match(/^ */)[0].length;
    const match = trimmed.match(/^([^:]+):(.*)$/);
    if (!match) {
      throw new Error("YAML parser supports simple mapping documents only. Use JSON for complex fixtures.");
    }

    const key = match[1].trim().replace(/^["']|["']$/g, "");
    const rest = match[2].trim();

    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) {
      stack.pop();
    }

    const parent = stack[stack.length - 1].value;
    const value = rest ? scalar(rest) : {};
    parent[key] = value;

    if (!rest) {
      stack.push({ indent, value });
    }
  }

  return root;
}

function scalar(value) {
  const unquoted = value.replace(/^["']|["']$/g, "");
  if (unquoted === "true") return true;
  if (unquoted === "false") return false;
  if (unquoted === "null") return null;
  if (/^-?\d+(\.\d+)?$/.test(unquoted)) return Number(unquoted);
  return unquoted;
}

function buildReport(spec, source) {
  const operations = collectOperations(spec);
  const tools = operations.map((operation) => inspectOperation(operation, spec));
  const totals = tools.reduce(
    (acc, tool) => {
      acc.blockers += tool.findings.filter((finding) => finding.severity === "blocker").length;
      acc.warnings += tool.findings.filter((finding) => finding.severity === "warning").length;
      acc.agentReady += tool.recommendation === "expose-as-tool" ? 1 : 0;
      return acc;
    },
    { blockers: 0, warnings: 0, agentReady: 0 }
  );

  return {
    kit: "openapi-mcp-contract-check-kit",
    version: "0.1.0",
    source,
    title: spec.info?.title ?? "Untitled OpenAPI document",
    summary: {
      operations: operations.length,
      agentReady: totals.agentReady,
      blockers: totals.blockers,
      warnings: totals.warnings
    },
    tools
  };
}

function collectOperations(spec) {
  const methods = new Set(["get", "post", "put", "patch", "delete", "head", "options"]);
  const paths = spec.paths ?? {};
  const operations = [];

  for (const [route, pathItem] of Object.entries(paths)) {
    if (!pathItem || typeof pathItem !== "object") continue;

    for (const [method, operation] of Object.entries(pathItem)) {
      if (!methods.has(method.toLowerCase()) || !operation || typeof operation !== "object") continue;
      operations.push({
        method: method.toUpperCase(),
        route,
        operationId: operation.operationId ?? "",
        summary: operation.summary ?? "",
        description: operation.description ?? "",
        security: operation.security,
        requestBody: operation.requestBody,
        parameters: [...(pathItem.parameters ?? []), ...(operation.parameters ?? [])],
        responses: operation.responses ?? {}
      });
    }
  }

  return operations;
}

function inspectOperation(operation, spec) {
  const findings = [];
  const candidateName = toToolName(operation.operationId || `${operation.method}_${operation.route}`);
  const description = operation.description || operation.summary || "";
  const requestDepth = maxDepth(operation.requestBody);
  const responseDepth = maxDepth(operation.responses);
  const hasSecurity = hasOperationSecurity(operation, spec);
  const mutates = ["POST", "PUT", "PATCH", "DELETE"].includes(operation.method);

  if (!operation.operationId) {
    findings.push(finding("blocker", "missing-operation-id", "Add a stable operationId before exposing this endpoint as a tool."));
  } else if (!/^[A-Za-z][A-Za-z0-9_]{2,63}$/.test(candidateName)) {
    findings.push(finding("blocker", "tool-name-shape", "Use a short alphanumeric operationId that maps cleanly to an MCP tool name."));
  }

  if (description.length > 420) {
    findings.push(finding("warning", "long-description", "Condense the description so an agent can compare tools without prompt bloat."));
  }

  if (!description) {
    findings.push(finding("warning", "missing-description", "Add a short action-oriented description for tool selection."));
  }

  if (requestDepth > 8) {
    findings.push(finding("warning", "deep-request-schema", `Request schema depth is ${requestDepth}; consider a flatter tool input contract.`));
  }

  if (responseDepth > 10) {
    findings.push(finding("warning", "deep-response-schema", `Response schema depth is ${responseDepth}; document which fields matter to agents.`));
  }

  if (hasSecurity) {
    findings.push(finding("warning", "auth-env-placeholder", "Document required env placeholders such as API_BASE_URL and API_TOKEN instead of hardcoding credentials."));
  }

  const recommendation = chooseRecommendation(operation, findings, mutates);

  return {
    endpoint: `${operation.method} ${operation.route}`,
    operationId: operation.operationId || null,
    candidateToolName: candidateName,
    recommendation,
    mcpStyleContract: {
      name: candidateName,
      description: compactDescription(description || operation.route),
      inputNotes: summarizeInputs(operation),
      auth: hasSecurity ? "requires-env-placeholder" : "none-declared"
    },
    findings
  };
}

function chooseRecommendation(operation, findings, mutates) {
  if (findings.some((finding) => finding.severity === "blocker")) return "hold";
  if (mutates && !operation.description) return "review-before-exposing";
  if (operation.method === "GET" || operation.summary || operation.description) return "expose-as-tool";
  return "review-before-exposing";
}

function toToolName(value) {
  return String(value)
    .replace(/[{}]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
}

function compactDescription(value) {
  const oneLine = String(value).replace(/\s+/g, " ").trim();
  return oneLine.length <= 180 ? oneLine : `${oneLine.slice(0, 177)}...`;
}

function hasOperationSecurity(operation, spec) {
  if (Array.isArray(operation.security) && operation.security.length > 0) return true;
  if (Array.isArray(spec.security) && spec.security.length > 0) return true;
  const schemes = spec.components?.securitySchemes;
  return Boolean(schemes && Object.keys(schemes).length > 0);
}

function summarizeInputs(operation) {
  const parts = [];
  const pathParams = operation.parameters.filter((param) => param.in === "path").map((param) => param.name);
  const queryParams = operation.parameters.filter((param) => param.in === "query").map((param) => param.name);

  if (pathParams.length) parts.push(`path: ${pathParams.join(", ")}`);
  if (queryParams.length) parts.push(`query: ${queryParams.join(", ")}`);
  if (operation.requestBody) parts.push("body: requestBody declared");

  return parts.length ? parts : ["no explicit inputs"];
}

function maxDepth(value, seen = new WeakSet()) {
  if (!value || typeof value !== "object") return 0;
  if (seen.has(value)) return 0;
  seen.add(value);

  let depth = 1;
  for (const child of Object.values(value)) {
    depth = Math.max(depth, 1 + maxDepth(child, seen));
  }
  return depth;
}

function finding(severity, code, message) {
  return { severity, code, message };
}

function printMarkdown(report) {
  console.log(`# MCP-style Tool Contract Report`);
  console.log("");
  console.log(`Source: ${report.source}`);
  console.log(`API: ${report.title}`);
  console.log("");
  console.log(`Operations: ${report.summary.operations}`);
  console.log(`Agent-ready candidates: ${report.summary.agentReady}`);
  console.log(`Blockers: ${report.summary.blockers}`);
  console.log(`Warnings: ${report.summary.warnings}`);
  console.log("");

  for (const tool of report.tools) {
    console.log(`## ${tool.endpoint}`);
    console.log(`- operationId: ${tool.operationId ?? "(missing)"}`);
    console.log(`- candidate tool: ${tool.candidateToolName || "(none)"}`);
    console.log(`- recommendation: ${tool.recommendation}`);
    console.log(`- auth: ${tool.mcpStyleContract.auth}`);
    console.log(`- inputs: ${tool.mcpStyleContract.inputNotes.join("; ")}`);

    if (tool.findings.length) {
      console.log("- findings:");
      for (const item of tool.findings) {
        console.log(`  - [${item.severity}] ${item.code}: ${item.message}`);
      }
    } else {
      console.log("- findings: none");
    }
    console.log("");
  }
}
