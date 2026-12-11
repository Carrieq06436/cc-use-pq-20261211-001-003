import { stages } from "../intake/catalog.js";
import { choose, number } from "../intake/guards.js";
import { classifySignal } from "../intake/triage.js";
import { settlement } from "./financial.js";

function balanceView(item) {
  if (!item) return null;
  const value = settlement(item);
  return {
    status: item.status ?? null,
    originalAmount: item.amount,
    ...value,
    corrected: (item.corrections ?? []).length > 0,
    receiptCount: (item.receipts ?? []).length,
    refundCount: (item.refunds ?? []).length,
  };
}
function summary(record) {
  return {
    id: record.id,
    source: record.source,
    point: record.point,
    observed: record.observed,
    created: record.created,
    reporter: record.reporter,
    summary: record.summary,
    stage: record.stage,
    status: stages[record.stage],
    concerns: classifySignal(record),
    evidenceCount: record.evidence.length,
    evidenceSeal: record.evidenceSeal,
    assessment: record.assessment ? { ...record.assessment } : null,
    investigation: record.investigation ? { ...record.investigation } : null,
    fine: balanceView(record.fine),
    rescue: balanceView(record.rescue),
    remedy: record.remedy ? { ...record.remedy, progress: [...record.remedy.progress] } : null,
    review: record.review ? { ...record.review } : null,
  };
}
function receiptView(row, withReference = false) {
  return {
    ...(withReference ? { reference: row.reference } : {}),
    amount: row.amount,
    department: row.department,
    minute: row.minute,
    effectiveMinute: row.effectiveMinute,
  };
}
export function list(state) {
  return {
    revision: state.revision,
    minute: state.minute,
    cases: Object.values(state.cases)
      .map(summary)
      .sort((a, b) => b.created - a.created || b.id.localeCompare(a.id)),
  };
}
export function detail(state, id) {
  const record = choose(state.cases, id, "案卷");
  return {
    ...summary(record),
    revision: state.revision,
    fine: record.fine
      ? {
          ...balanceView(record.fine),
          minute: record.fine.minute,
          receipts: (record.fine.receipts ?? []).map((row) => receiptView(row, true)),
        }
      : null,
    rescue: record.rescue
      ? {
          ...balanceView(record.rescue),
          operationId: record.rescue.operationId,
          minutes: record.rescue.minutes,
          minute: record.rescue.minute,
          corrections: (record.rescue.corrections ?? []).map((row) => ({
            amount: row.amount,
            previous: row.previous,
            effectiveMinute: row.effectiveMinute,
            minute: row.minute,
          })),
          receipts: (record.rescue.receipts ?? []).map(receiptView),
          refunds: (record.rescue.refunds ?? []).map((row) => ({
            amount: row.amount,
            status: row.status,
            declaredMinute: row.declaredMinute,
            paidMinute: row.paidMinute,
          })),
        }
      : null,
    evidence: record.evidence.map(({ body, ...meta }) => meta),
    events: state.events.filter((row) => row.id === id),
  };
}
export function financeBasis(state, id, options = {}) {
  const record = choose(state.cases, id, "案卷"),
    revision = number(options.version ?? state.revision, 0, state.revision, "凭据版本");
  return {
    id,
    revision,
    fine: record.fine
      ? {
          department: record.fine.department,
          reference: record.fine.reference,
          minute: record.fine.minute,
          originalAmount: record.fine.amount,
          receipts: (record.fine.receipts ?? []).map((row) => ({ ...row })),
        }
      : null,
    rescue: record.rescue
      ? {
          department: record.rescue.department,
          operationId: record.rescue.operationId,
          minutes: record.rescue.minutes,
          minute: record.rescue.minute,
          originalAmount: record.rescue.amount,
          corrections: (record.rescue.corrections ?? []).map((row) => ({ ...row })),
          receipts: (record.rescue.receipts ?? []).map((row) => ({ ...row })),
          refunds: (record.rescue.refunds ?? []).map((row) => ({ ...row })),
        }
      : null,
  };
}
export function evidencePage(state, id, options) {
  const record = choose(state.cases, id, "案卷"),
    version = number(options.version ?? state.revision, 0, state.revision, "证据版本");
  const after = number(options.after ?? 0, 0, version, "证据起点"),
    size = number(options.size ?? 8, 1, 30, "页长");
  const available = new Set(state.events.filter((event) => event.id === id && event.sequence <= version).flatMap((event) => event.evidenceIds ?? []));
  const rows = record.evidence.filter((row) => available.has(row.id));
  const items = rows.slice(after, after + size).map(({ body, ...metadata }) => metadata);
  return {
    id,
    version,
    items,
    next: after + items.length < rows.length ? after + items.length : null,
    total: rows.length,
  };
}
export function attachmentBody(state, id, evidenceId) {
  const record = choose(state.cases, id, "案卷"),
    file = record.evidence.find((row) => row.id === evidenceId);
  return file
    ? {
        id: file.id,
        name: file.name,
        kind: file.kind,
        body: file.body,
        digest: file.digest,
      }
    : null;
}
