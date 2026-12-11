import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openLedger } from "../casework/ledger.js";
import { outstanding } from "../casework/financial.js";

function store(t) {
  const dir = mkdtempSync(join(tmpdir(), "mountain-refund-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return openLedger(join(dir, "cases.sqlite"));
}
const opening = {
  action: "observe",
  actor: "ranger",
  revision: 0,
  minute: 490,
  source: "合成巡护",
  point: "M-A",
  observed: 480,
  summary: "合成风险线索",
  evidence: { name: "现场摘要", kind: "field-note", body: "合成正文" },
};
function body(revision, extra) {
  return {
    action: "collectRescue",
    actor: "rescue",
    id: "C0001",
    revision,
    minute: 494,
    amount: 9200,
    reference: "PAY-001",
    effectiveMinute: 492,
    ...extra,
  };
}

function prepared(t) {
  const ledger = store(t);
  ledger.accept("refund-op-000001", opening);
  ledger.accept("refund-op-000002", {
    action: "assess",
    actor: "county",
    id: "C0001",
    revision: 1,
    minute: 491,
    outcome: "substantiated",
    summary: "复核属实",
    evidenceIds: ["E0001"],
  });
  ledger.accept("refund-op-000003", {
    action: "fine",
    actor: "county",
    id: "C0001",
    revision: 2,
    minute: 492,
    amount: 800,
    reference: "R-1",
  });
  ledger.accept("refund-op-000004", {
    action: "cost",
    actor: "rescue",
    id: "C0001",
    revision: 3,
    minute: 493,
    amount: 9200,
    minutes: 125,
    operationId: "RES-DEMO-77",
  });
  ledger.accept("refund-op-000005", body(4, {}));
  return ledger;
}

test("同一退款凭据重复提交回到原确认且不新增版次", (t) => {
  const ledger = prepared(t),
    corrected = ledger.accept("refund-op-000006", {
      action: "correctRescue",
      actor: "rescue",
      id: "C0001",
      revision: 5,
      minute: 495,
      amount: 6800,
      reference: "COR-001",
      reason: "重复计算支援时长",
      effectiveMinute: 494,
    });
  assert.equal(corrected.receipt.revision, 6);
  const first = ledger.accept("refund-op-000007", {
    action: "refundRescue",
    actor: "rescue",
    id: "C0001",
    revision: 6,
    minute: 496,
    amount: 2400,
    reference: "REF-001",
  });
  assert.equal(first.receipt.revision, 7);
  const repeated = ledger.accept("refund-op-000007", {
    action: "refundRescue",
    actor: "rescue",
    id: "C0001",
    revision: 6,
    minute: 496,
    amount: 2400,
    reference: "REF-001",
  });
  assert.equal(repeated.replay, true);
  assert.equal(repeated.receipt.revision, 7);
  assert.equal(ledger.current().revision, 7);
  assert.equal(ledger.current().cases.C0001.rescue.refunds.length, 1);
  assert.equal(outstanding(ledger.current().cases.C0001, "rescue").pending, 2400);
  ledger.close();
});

test("第二位核算员确认已送达凭据后，重复登记凭据不覆盖到账原事实", (t) => {
  const ledger = prepared(t);
  try {
    const receipt = ledger.current().cases.C0001.rescue.receipts[0];
    assert.equal(receipt.amount, 9200);
    assert.equal(receipt.effectiveMinute, 492);
    assert.equal(receipt.minute, 494);
    assert.equal(receipt.department, "救援核算");
    const duplicate = {
      action: "collectRescue",
      actor: "rescue",
      id: "C0001",
      revision: 5,
      minute: 496,
      amount: 9200,
      reference: "PAY-001",
      effectiveMinute: 495,
    };
    assert.throws(() => ledger.accept("refund-op-000008", duplicate), { code: "receipt" });
    assert.equal(ledger.current().revision, 5);
    assert.equal(JSON.stringify(ledger.current().cases.C0001.rescue.receipts), JSON.stringify([receipt]));
  } finally {
    ledger.close();
  }
});

test("同一退款凭据经不同操作编号重放也回到原确认、不推进版次", (t) => {
  const ledger = prepared(t);
  try {
    ledger.accept("refund-op-000006", {
      action: "correctRescue",
      actor: "rescue",
      id: "C0001",
      revision: 5,
      minute: 495,
      amount: 6800,
      reference: "COR-001",
      reason: "重复计算支援时长",
      effectiveMinute: 494,
    });
    const first = ledger.accept("refund-op-000007", {
      action: "refundRescue",
      actor: "rescue",
      id: "C0001",
      revision: 6,
      minute: 496,
      amount: 2400,
      reference: "REF-001",
    });
    assert.equal(first.receipt.revision, 7);
    const other = ledger.accept("refund-op-000009", {
      action: "refundRescue",
      actor: "rescue",
      id: "C0001",
      revision: 6,
      minute: 496,
      amount: 2400,
      reference: "REF-001",
    });
    assert.equal(other.replay, true);
    assert.equal(other.receipt.revision, 7);
    assert.equal(ledger.current().revision, 7);
    assert.equal(ledger.current().events.length, 7);
    const confirmation = ledger.accept("refund-op-000010", {
      action: "confirmRefund",
      actor: "rescue",
      id: "C0001",
      revision: 7,
      minute: 497,
      reference: "REF-001",
    });
    assert.equal(confirmation.receipt.revision, 8);
    const confirmedAgain = ledger.accept("refund-op-000011", {
      action: "refundRescue",
      actor: "rescue",
      id: "C0001",
      revision: 7,
      minute: 498,
      amount: 2400,
      reference: "REF-001",
    });
    assert.equal(confirmedAgain.replay, true, "已付款凭据经旧版次重复提交也回到原确认");
    assert.equal(ledger.current().revision, 8);
    assert.equal(ledger.current().events.length, 8);
  } finally {
    ledger.close();
  }
});

test("退款确认独立登记付款版次，凭据重放不推进账本", (t) => {
  const ledger = prepared(t);
  try {
    ledger.accept("refund-op-000006", {
      action: "correctRescue",
      actor: "rescue",
      id: "C0001",
      revision: 5,
      minute: 495,
      amount: 6800,
      reference: "COR-001",
      reason: "重复计算支援时长",
      effectiveMinute: 494,
    });
    ledger.accept("refund-op-000007", {
      action: "refundRescue",
      actor: "rescue",
      id: "C0001",
      revision: 6,
      minute: 496,
      amount: 2400,
      reference: "REF-001",
    });
    const paid = ledger.accept("refund-op-000008", {
      action: "confirmRefund",
      actor: "rescue",
      id: "C0001",
      revision: 7,
      minute: 497,
      reference: "REF-001",
    });
    assert.equal(paid.receipt.revision, 8);
    const repeat = ledger.accept("refund-op-000008", {
      action: "confirmRefund",
      actor: "rescue",
      id: "C0001",
      revision: 7,
      minute: 497,
      reference: "REF-001",
    });
    assert.equal(repeat.replay, true);
    assert.equal(ledger.current().revision, 8);
    const refund = ledger.current().cases.C0001.rescue.refunds[0];
    assert.equal(refund.status, "completed");
    assert.equal(refund.paidMinute, 497);
    assert.equal(refund.registeredRevision, 7);
    assert.equal(refund.paidRevision, 8);
  } finally {
    ledger.close();
  }
});
