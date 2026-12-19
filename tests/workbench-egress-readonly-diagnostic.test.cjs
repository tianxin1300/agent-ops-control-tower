'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const workflow = fs.readFileSync(path.join(__dirname, '..', '.github/workflows/verify-cloudflare-build-incident.yml'), 'utf8');

test('EGRESS-012: Cloudflare egress verification is GET-only and cannot mutate account resources', () => {
  assert.match(workflow, /CLOUDFLARE_API_TOKEN:\s*\$\{\{\s*secrets\.CLOUDFLARE_API_TOKEN\s*\}\}/);
  assert.match(workflow, /CLOUDFLARE_ACCOUNT_ID:\s*\$\{\{\s*secrets\.CLOUDFLARE_ACCOUNT_ID\s*\}\}/);
  assert.match(workflow, /permissions:\s*\n\s+contents:\s+read/);
  assert.match(workflow, /method="GET"/);
  assert.match(workflow, /WORKER_NAME:\s*openmanus-gateway/);
  assert.match(workflow, /worker != "openmanus-gateway"/);
  assert.doesNotMatch(workflow, /inputs\.worker_name/);
  assert.doesNotMatch(workflow, /method\s*=\s*["'](?:POST|PUT|PATCH|DELETE)["']/i);
  assert.doesNotMatch(workflow, /curl\s+-X\s+(?:POST|PUT|PATCH|DELETE)|wrangler\s+deploy|wrangler\s+secret\s+put/i);
  assert.match(workflow, /workers\/scripts\/.*\/settings/);
  assert.match(workflow, /gateway\/rules/);
  assert.match(workflow, /gateway\/locations/);
  assert.match(workflow, /gateway\/proxy_endpoints/);
  assert.match(workflow, /GATEWAY_LOCATION_SUMMARY/);
  assert.match(workflow, /GATEWAY_PROXY_ENDPOINT_SUMMARY/);
  assert.match(workflow, /endpoints = location.get\("endpoints"\)/);
  assert.match(workflow, /doh_enabled/);
  assert.match(workflow, /ipv4_enabled/);
  assert.match(workflow, /subdomain_present/);
  assert.match(workflow, /teamnet\/virtual_networks/);
  assert.match(workflow, /teamnet\/routes/);
  assert.match(workflow, /connectivity\/directory\/services/);
  assert.match(workflow, /\("ALL_TUNNELS", "\/tunnels\?per_page=1000&page=1"\)/);
  assert.match(workflow, /\("MESH_NODES", "\/warp_connector\?per_page=1000&page=1"\)/);
  assert.match(workflow, /\("WAN_ONRAMPS", "\/magic\/cloud\/onramps"\)/);
  assert.match(workflow, /\("MAGIC_SITES", "\/magic\/sites"\)/);
  assert.match(workflow, /\("MAGIC_IPSEC_TUNNELS", "\/magic\/ipsec_tunnels"\)/);
  assert.match(workflow, /\("MAGIC_ROUTES", "\/magic\/routes"\)/);
  assert.match(workflow, /MAGIC_SITE_WAN_SUMMARY/);
  assert.match(workflow, /TUNNEL_TYPE_COUNTS/);
  assert.match(workflow, /label \+ "_ACTIVE_COUNT=/);
  assert.match(workflow, /for label in \("ALL_TUNNELS", "MESH_NODES", "WAN_ONRAMPS"/);
  assert.match(workflow, /count_active\(label\)/);
  assert.match(workflow, /DIAGNOSTIC_MODE=READ_ONLY_GET_ONLY/);
  assert.doesNotMatch(workflow, /\n {20}print\("DIAGNOSTIC_MODE=/);
  assert.doesNotMatch(workflow, /print\s*\(\s*(?:token|account)\b/i);
});


test('EGRESS-015: Cloudflare route diagnostics classify every non-global CIDR, including shared address space', () => {
  assert.match(workflow, /parsed = ipaddress\.ip_network\(network, strict=False\)/);
  assert.match(workflow, /non_global = not parsed\.is_global/);
  assert.match(workflow, /"non_global": non_global/);
  assert.doesNotMatch(workflow, /private_or_reserved|parsed\.is_private\s+or\s+parsed\.is_loopback/);
});

test('EGRESS-019: Gateway configuration diagnostics read TLS settings from the Cloudflare settings envelope', () => {
  assert.match(workflow, /config_result = results\["GATEWAY_CONFIGURATION"\]\[1\]/);
  assert.match(workflow, /config = config_result\.get\("settings"\)/);
  assert.match(workflow, /tls = config\.get\("tls_decrypt"\)/);
  assert.match(workflow, /GATEWAY_TLS_DECRYPT_ENABLED/);
  assert.match(workflow, /GATEWAY_TLS_CERTIFICATE_CONFIGURED/);
  assert.match(workflow, /GATEWAY_INSPECTION_MODE/);
});

test('EGRESS-020: Cloudflare diagnostic preserves precise authorization failure evidence without exposing credentials', () => {
  assert.match(workflow, /FORBIDDEN_UNCLASSIFIED/);
  assert.match(workflow, /UNAUTHENTICATED_OR_INVALID_TOKEN/);
  assert.match(workflow, /_ERROR_.*_CODE/);
  assert.match(workflow, /_ERROR_.*_MESSAGE/);
  assert.match(workflow, /def safe_error\(value\)/);
  assert.ok(workflow.includes('text = text.replace(account, "[REDACTED_ACCOUNT_ID]")'));
  assert.match(workflow, /ACCOUNT_SCOPE/);
  assert.match(workflow, /method="GET"/);
  assert.doesNotMatch(workflow, /READ_PERMISSION_MISSING/);
  assert.doesNotMatch(workflow, /method\s*=\s*["'](?:POST|PUT|PATCH|DELETE)["']/i);
});

test('EGRESS-021: Cloudflare feature-disabled and missing API-route responses are classified distinctly from missing permissions', () => {
  assert.match(workflow, /FEATURE_NOT_ENABLED/);
  assert.match(workflow, /API_ROUTE_UNAVAILABLE/);
  assert.match(workflow, /"1101"/);
  assert.match(workflow, /"10404"/);
  assert.match(workflow, /FORBIDDEN_UNCLASSIFIED/);
});
