import assert from "node:assert/strict";
import test from "node:test";
import { harness } from "./scenario.js";
import { outstanding, settlement } from "../casework/financial.js";
import { integrity } from "../casework/integrity.js";
import { reconcile } from "../casework/reconciliation.js";
import { detail, financeBasis } from "../casework/projections.js";
import { freeze } from "../casework/report.js";

function corrected() {
  const app = harness(),
    { id } = app.observe();
  app.assess(id);
  app.fine(id, 1000);
  app.cost(id, 9200);
  app.step("collectRescue", {
    actor: "rescue",
    id,
    minute: 493,
    amount: 9200,
    reference: "PAY-001",
    effectiveMinute: 492,
  });
  app.step("correctRescue", {
    actor: "rescue",
    id,
    minute: 494,
    amount: 6800,
    reference: "COR-001",
    reason: "重复计算一段支援时长",
    effectiveMinute: 493,
  });
  return { app, id };
}

test("更正保留原核定与到账原事实，待退在实际付款前只显示待退", () => {
  const { app, id } = corrected(),
    record = app.state().cases[id];
  assert.equal(record.rescue.amount, 9200);
  assert.equal(record.rescue.receipts.length, 1);
  assert.equal(record.rescue.receipts[0].amount, 9200);
  assert.equal(record.rescue.receipts[0].effectiveMinute, 492);
  assert.equal(record.rescue.corrections.length, 1);
  assert.equal(record.rescue.corrections[0].previous, 9200);
  const ledger = outstanding(record, "rescue");
  assert.equal(ledger.assessed, 6800);
  assert.equal(ledger.received, 9200);
  assert.equal(ledger.refunded, 0);
  assert.equal(ledger.net, 9200);
  assert.equal(ledger.refundDue, 2400);
  assert.equal(ledger.balance, 0);
  const pending = app.step("refundRescue", {
    actor: "rescue",
    id,
    minute: 495,
    amount: 2400,
    reference: "REF-001",
  });
  assert.equal(pending.refund.status, "pending");
  const midway = outstanding(app.state().cases[id], "rescue");
  assert.equal(midway.pending, 2400);
  assert.equal(midway.refunded, 0);
  assert.equal(midway.net, 9200, "待退未付款前不减少净收");
  assert.equal(midway.netBalance, -2400);
  assert.equal(integrity(app.state()).money.received, 9200);
  assert.equal(integrity(app.state()).failed, 0);
});

test("退款实际付款后才减少净收，重复同一退款凭据回到原确认", () => {
  const { app, id } = corrected();
  app.step("refundRescue", { actor: "rescue", id, minute: 495, amount: 2400, reference: "REF-001" });
  const paid = app.step("confirmRefund", { actor: "rescue", id, minute: 496, reference: "REF-001" });
  const record = app.state().cases[id];
  assert.equal(paid.refund.status, "completed");
  assert.equal(record.rescue.refunds[0].paidMinute, 496);
  assert.equal(record.rescue.refunds[0].registeredRevision > 0, true);
  const settled = outstanding(record, "rescue");
  assert.equal(settled.refunded, 2400);
  assert.equal(settled.pending, 0);
  assert.equal(settled.net, 6800);
  assert.equal(settled.netBalance, 0);
  const revision = app.state().revision,
    again = app.step("refundRescue", { actor: "rescue", id, minute: 497, amount: 2400, reference: "REF-001" });
  assert.equal(again.replay, true);
  assert.equal(again.revision, revision);
  assert.equal(app.state().revision, revision, "重复凭据不推进版次");
  assert.equal(app.state().cases[id].rescue.refunds.length, 1);
  assert.equal(app.step("confirmRefund", { actor: "rescue", id, minute: 498, reference: "REF-001" }).replay, true);
  app.step("collectFine", { actor: "county", id, minute: 499, amount: 100, reference: "FINE-1" });
  assert.equal(app.state().revision, revision + 1);
  const after = app.step("refundRescue", { actor: "rescue", id, minute: 500, amount: 2400, reference: "REF-001" });
  assert.equal(after.replay, true, "凭据已确认后再次提交仍回到原确认");
  assert.equal(app.state().revision, revision + 1);
});

test("更正前生效的到账凭据可以补录，更正后到账受新核定限额约束", () => {
  const app = harness(),
    { id } = app.observe();
  app.assess(id);
  app.fine(id, 1000);
  app.cost(id, 9200);
  app.step("collectRescue", { actor: "rescue", id, minute: 493, amount: 4600, reference: "PAY-001", effectiveMinute: 492 });
  app.step("correctRescue", {
    actor: "rescue",
    id,
    minute: 494,
    amount: 3000,
    reference: "COR-001",
    reason: "重复计算支援时长",
    effectiveMinute: 493,
  });
  app.step("collectRescue", {
    actor: "rescue",
    id,
    minute: 495,
    amount: 4600,
    reference: "PAY-002",
    effectiveMinute: 491,
  });
  assert.equal(outstanding(app.state().cases[id], "rescue").received, 9200);
  assert.equal(app.state().cases[id].rescue.receipts[1].reference, "PAY-002");
  assert.equal(app.state().cases[id].rescue.receipts[1].effectiveMinute, 491);
  app.reject(
    "collectRescue",
    { actor: "rescue", id, minute: 496, amount: 200, reference: "PAY-003", effectiveMinute: 496 },
    "balance",
  );
  app.reject(
    "collectRescue",
    { actor: "rescue", id, minute: 496, amount: 100, reference: "PAY-002", effectiveMinute: 496 },
    "receipt",
  );
});

test("更正金额不得使净收低于核定，退款不得超出应退", () => {
  const { app, id } = corrected();
  app.reject(
    "refundRescue",
    { actor: "rescue", id, minute: 495, amount: 2401, reference: "REF-OVER" },
    "number",
  );
  assert.equal(app.state().cases[id].rescue.refunds.length, 0);
  app.step("refundRescue", { actor: "rescue", id, minute: 495, amount: 2400, reference: "REF-001" });
  app.step("confirmRefund", { actor: "rescue", id, minute: 496, reference: "REF-001" });
  app.reject(
    "refundRescue",
    { actor: "rescue", id, minute: 497, amount: 100, reference: "REF-001" },
    "refund",
  );
  assert.equal(app.state().cases[id].rescue.refunds.length, 1);
  app.reject("confirmRefund", { actor: "rescue", id, minute: 498, reference: "REF-404" }, "refund");
});

test("更正只允许一次且仅供救援岗，公开摘要不泄露完整凭据", () => {
  const { app, id } = corrected();
  app.reject(
    "correctRescue",
    { actor: "rescue", id, minute: 495, amount: 6900, reference: "COR-2", reason: "再次更正", effectiveMinute: 495 },
    "decision",
  );
  app.reject(
    "correctRescue",
    { actor: "county", id, minute: 495, amount: 6900, reference: "COR-2", reason: "越权更正", effectiveMinute: 495 },
    "role",
  );
  const listed = detail(app.state(), id);
  assert.equal(JSON.stringify(listed), JSON.stringify(detail(app.state(), id)));
  assert.equal(listed.rescue.corrected, true);
  assert.equal(listed.rescue.assessed, 6800);
  assert.equal(JSON.stringify(listed.rescue).includes("COR-001"), false);
  const basis = financeBasis(app.state(), id);
  assert.equal(basis.rescue.corrections[0].reference, "COR-001");
  assert.equal(basis.rescue.receipts[0].reference, "PAY-001");
  assert.equal(basis.rescue.originalAmount, 9200);
});

test("冻结批次记录更正后金额与退款，后续案件不改写已冻结账表", () => {
  const { app, id } = corrected();
  app.step("refundRescue", { actor: "rescue", id, minute: 495, amount: 2400, reference: "REF-001" });
  app.step("confirmRefund", { actor: "rescue", id, minute: 496, reference: "REF-001" });
  const frozen = freeze(app.state(), { name: "shift-004", version: app.state().revision }),
    before = JSON.stringify(frozen);
  app.step("collectFine", { actor: "county", id, minute: 497, amount: 250, reference: "FINE-1" });
  app.observe({ point: "M-B" });
  assert.equal(JSON.stringify(freeze(app.state(), { name: "shift-004", version: app.state().revision })), before);
  assert.equal(frozen.records[0].rescue.amount, 6800);
  assert.equal(frozen.records[0].rescue.refunds[0].status, "completed");
  const check = reconcile(app.state());
  assert.equal(check.consistent, true, JSON.stringify(check.mismatches));
  assert.equal(check.accountability[0].rescue.pending, 0);
  assert.equal(check.accountability[0].rescue.netBalance, 0);
  assert.equal(settlement(app.state().cases[id].fine).balance, 750);
});
