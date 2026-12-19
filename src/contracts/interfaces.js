import { ERROR_CODES, SliceError } from './ueap.js';

/**
 * Interface-only boundaries for deferred architecture layers (P0-P7).
 * Slice 1 intentionally implements ONLY the local single-chain pipeline:
 *   Chat Instruction -> Real AI File Edit -> LocalNodeExecutor Verification
 *   -> Live Streamed Logs -> Stop at AWAITING_APPROVAL.
 *
 * Every other layer is defined strictly as an interface contract and fails closed
 * with NOT_IMPLEMENTED until its dedicated slice is built.
 */
export class NotImplementedError extends SliceError {
  constructor(layer, method) {
    super(
      ERROR_CODES.NOT_IMPLEMENTED,
      `[${layer}] ${method} is an interface placeholder and is not implemented in Slice 1.`,
      { status: 501, details: { layer, method } }
    );
    this.name = 'NotImplementedError';
  }
}

/** P0 — Provider-neutral Identity & Account Linking (interface only) */
export class IdentityProvider {
  async authenticate(_request) { throw new NotImplementedError('P0:IdentityProvider', 'authenticate'); }
  async linkAccount(_userId, _externalIdentity) { throw new NotImplementedError('P0:IdentityProvider', 'linkAccount'); }
  async revokeSession(_sessionId) { throw new NotImplementedError('P0:IdentityProvider', 'revokeSession'); }
}

/** P1 — Multi-Agent Team Orchestrator (interface only; Slice 1 uses a single direct editor chain) */
export class TeamOrchestrator {
  async plan(_envelope) { throw new NotImplementedError('P1:TeamOrchestrator', 'plan'); }
  async delegate(_taskId, _agentRole, _handoff) { throw new NotImplementedError('P1:TeamOrchestrator', 'delegate'); }
  async review(_taskId, _artifactRef) { throw new NotImplementedError('P1:TeamOrchestrator', 'review'); }
}

/** P2 — BYOA ProviderAccount Registry (interface only) */
export class ProviderAccountRegistry {
  async listAccounts(_ownerId) { throw new NotImplementedError('P2:ProviderAccountRegistry', 'listAccounts'); }
  async bindAccount(_ownerId, _grant) { throw new NotImplementedError('P2:ProviderAccountRegistry', 'bindAccount'); }
  async revokeGrant(_ownerId, _grantRef) { throw new NotImplementedError('P2:ProviderAccountRegistry', 'revokeGrant'); }
}

/** P2 — Account-aware Model Gateway (interface only) */
export class ModelGateway {
  async listModels(_accountRef) { throw new NotImplementedError('P2:ModelGateway', 'listModels'); }
  async invoke(_request) { throw new NotImplementedError('P2:ModelGateway', 'invoke'); }
}

/** P2/Runtime — Executor Adapter contract (implemented ONLY by LocalNodeExecutor in Slice 1) */
export class ExecutorAdapter {
  get kind() { return 'abstract'; }
  /**
   * @param {{ cwd: string, command: string, args: string[], timeoutMs: number, signal?: AbortSignal, onLog?: (chunk: { stream: 'stdout'|'stderr'|'system', text: string }) => void }} _spec
   * @returns {Promise<{ exitCode: number | null, signal: string | null, durationMs: number, stdout: string, stderr: string, timedOut: boolean, cancelled: boolean, commandDisplay: string }>}
   */
  async runVerification(_spec) {
    throw new NotImplementedError('P2:ExecutorAdapter', 'runVerification');
  }
}

/** P3 — Tool Hub Registry & Lifecycle (interface only) */
export class ToolRegistry {
  async discover(_query) { throw new NotImplementedError('P3:ToolRegistry', 'discover'); }
  async install(_toolId, _targetRuntime) { throw new NotImplementedError('P3:ToolRegistry', 'install'); }
  async authorize(_toolId, _scope) { throw new NotImplementedError('P3:ToolRegistry', 'authorize'); }
  async invoke(_toolId, _params, _context) { throw new NotImplementedError('P3:ToolRegistry', 'invoke'); }
  async revoke(_toolId, _scope) { throw new NotImplementedError('P3:ToolRegistry', 'revoke'); }
}

/** P4 — Durable Workflow Engine & Scheduler (interface only) */
export class WorkflowScheduler {
  async enqueue(_workflowSpec) { throw new NotImplementedError('P4:WorkflowScheduler', 'enqueue'); }
  async pause(_workflowId) { throw new NotImplementedError('P4:WorkflowScheduler', 'pause'); }
  async resume(_workflowId, _checkpointRef) { throw new NotImplementedError('P4:WorkflowScheduler', 'resume'); }
  async cancel(_workflowId) { throw new NotImplementedError('P4:WorkflowScheduler', 'cancel'); }
}

/** P5 — Centralized Trust & Policy Engine (interface only; Slice 1 uses minimal workspace sandbox guard) */
export class PolicyEngine {
  async evaluate(_context, _action, _resource) { throw new NotImplementedError('P5:PolicyEngine', 'evaluate'); }
  async verifyApproval(_approvalRef, _operationFingerprint) { throw new NotImplementedError('P5:PolicyEngine', 'verifyApproval'); }
}

/** P6 — Scoped Memory & Knowledge Store (interface only) */
export class MemoryStore {
  async read(_scope, _query) { throw new NotImplementedError('P6:MemoryStore', 'read'); }
  async write(_scope, _entry) { throw new NotImplementedError('P6:MemoryStore', 'write'); }
  async delete(_scope, _entryId) { throw new NotImplementedError('P6:MemoryStore', 'delete'); }
}

/** P6 — Unified Observability & Evidence Query (interface only) */
export class ObservabilityQuery {
  async queryByCorrelation(_correlationId) { throw new NotImplementedError('P6:ObservabilityQuery', 'queryByCorrelation'); }
  async getCostSummary(_scope) { throw new NotImplementedError('P6:ObservabilityQuery', 'getCostSummary'); }
}

/** P7 — Agent Package Registry & Store (interface only; non-commercial distribution) */
export class AgentPackageRegistry {
  async validateManifest(_manifest) { throw new NotImplementedError('P7:AgentPackageRegistry', 'validateManifest'); }
  async publish(_signedPackage) { throw new NotImplementedError('P7:AgentPackageRegistry', 'publish'); }
  async install(_packageRef, _consent) { throw new NotImplementedError('P7:AgentPackageRegistry', 'install'); }
}

/** Commercial — Provider-neutral Billing & Entitlements (interface only) */
export class BillingAdapter {
  async createCheckout(_order) { throw new NotImplementedError('Commercial:BillingAdapter', 'createCheckout'); }
  async handleWebhook(_payload, _signature) { throw new NotImplementedError('Commercial:BillingAdapter', 'handleWebhook'); }
  async getEntitlements(_userId) { throw new NotImplementedError('Commercial:BillingAdapter', 'getEntitlements'); }
}

export const DEFERRED_LAYER_INTERFACES = Object.freeze([
  { layer: 'P0', name: 'IdentityProvider', status: 'INTERFACE_ONLY' },
  { layer: 'P1', name: 'TeamOrchestrator', status: 'INTERFACE_ONLY' },
  { layer: 'P2', name: 'ProviderAccountRegistry', status: 'INTERFACE_ONLY' },
  { layer: 'P2', name: 'ModelGateway', status: 'INTERFACE_ONLY' },
  { layer: 'P2', name: 'ExecutorAdapter (Remote/Container)', status: 'INTERFACE_ONLY' },
  { layer: 'P3', name: 'ToolRegistry', status: 'INTERFACE_ONLY' },
  { layer: 'P4', name: 'WorkflowScheduler', status: 'INTERFACE_ONLY' },
  { layer: 'P5', name: 'PolicyEngine (Centralized)', status: 'INTERFACE_ONLY' },
  { layer: 'P6', name: 'MemoryStore', status: 'INTERFACE_ONLY' },
  { layer: 'P6', name: 'ObservabilityQuery', status: 'INTERFACE_ONLY' },
  { layer: 'P7', name: 'AgentPackageRegistry', status: 'INTERFACE_ONLY' },
  { layer: 'Commercial', name: 'BillingAdapter', status: 'INTERFACE_ONLY' },
]);
