import { assertThat, number, text } from "../intake/guards.js";

const openStages = ["dual", "remedy", "review", "closed"];

export function liability(record, stream) {
  const item = stream === "fine" ? record.fine : record.rescue;
  assertThat(item, "liability", "该追偿项目尚未核定");
  return item;
}
export function currentAmount(item) {
  return item.corrections?.at(-1)?.amount ?? item.amount;
}
export function settlement(item) {
  const assessed = currentAmount(item),
    received = (item.receipts ?? []).reduce((sum, row) => sum + row.amount, 0),
    refunds = item.refunds ?? [],
    refunded = refunds.filter((row) => row.status === "completed").reduce((sum, row) => sum + row.amount, 0),
    pending = refunds.filter((row) => row.status === "pending").reduce((sum, row) => sum + row.amount, 0),
    net = received - refunded;
  return {
    assessed,
    received,
    refunded,
    pending,
    balance: Math.max(0, assessed - received),
    refundDue: Math.max(0, received - refunded - assessed),
    net,
    netBalance: assessed - net,
  };
}
export function outstanding(record, stream) {
  return settlement(liability(record, stream));
}
function effectiveMinute(raw) {
  return number(raw.effectiveMinute ?? raw.minute, 0, raw.minute, "生效时点");
}
export function postReceipt(record, stream, raw, department) {
  const item = liability(record, stream),
    ledger = settlement(item),
    effective = effectiveMinute(raw),
    reference = text(raw.reference, "到账凭据编号", 70);
  assertThat(openStages.includes(record.stage), "stage", "此阶段不能登记追偿到账");
  assertThat(!(item.receipts ?? []).some((row) => row.reference === reference), "receipt", "到账凭据编号重复", 409);
  let limit = ledger.balance;
  const correction = stream === "rescue" ? item.corrections?.at(-1) : null;
  if (correction && effective < correction.effectiveMinute)
    limit = Math.max(limit, correction.previous - ledger.received);
  assertThat(limit > 0, "balance", "该凭据超出可登记到账范围", 409);
  const amount = number(raw.amount, 1, limit, "到账金额");
  const receipt = {
    amount,
    reference,
    department,
    minute: raw.minute,
    effectiveMinute: effective,
  };
  item.receipts = [...(item.receipts ?? []), receipt];
  return receipt;
}
export function correctCost(record, raw, department) {
  const item = record.rescue;
  assertThat(item, "liability", "该追偿项目尚未核定");
  assertThat(openStages.includes(record.stage), "stage", "此阶段不能更正救援费用");
  assertThat(!(item.corrections ?? []).length, "decision", "救援费用已经更正", 409);
  const correction = {
    amount: number(raw.amount, 0, 5000000, "更正后救援费用"),
    previous: currentAmount(item),
    reference: text(raw.reference, "更正依据", 80),
    reason: text(raw.reason, "更正说明", 150),
    department,
    minute: raw.minute,
    effectiveMinute: effectiveMinute(raw),
  };
  item.corrections = [correction];
  return correction;
}
export function postRefund(record, raw, department) {
  const item = record.rescue,
    reference = text(raw.reference, "退款凭据编号", 70);
  assertThat(item, "liability", "该追偿项目尚未核定");
  assertThat(openStages.includes(record.stage), "stage", "此阶段不能登记救援退款");
  const existing = (item.refunds ?? []).find((row) => row.reference === reference);
  if (existing) {
    assertThat(number(raw.amount, 1, 5000000, "退款金额") === existing.amount, "refund", "退款凭据编号已用于其他金额", 409);
    return { entry: existing, replay: true };
  }
  const ledger = settlement(item);
  assertThat(ledger.refundDue - ledger.pending > 0, "refund", "当前没有可登记的待退金额", 409);
  const entry = {
    reference,
    amount: number(raw.amount, 1, ledger.refundDue - ledger.pending, "退款金额"),
    department,
    declaredMinute: raw.minute,
    declaredStage: record.stage,
    status: "pending",
    registeredRevision: null,
    paidMinute: null,
    paidRevision: null,
    confirmedBy: null,
  };
  item.refunds = [...(item.refunds ?? []), entry];
  return { entry, replay: false };
}
export function confirmRefund(record, raw, department) {
  const item = record.rescue;
  assertThat(item, "liability", "该追偿项目尚未核定");
  assertThat(openStages.includes(record.stage), "stage", "此阶段不能确认救援退款");
  const entry = (item.refunds ?? []).find((row) => row.reference === text(raw.reference, "退款凭据编号", 70));
  assertThat(entry, "refund", "找不到该退款凭据", 404);
  if (entry.status === "completed") return { entry, replay: true };
  entry.status = "completed";
  entry.paidMinute = raw.minute;
  entry.confirmedBy = department;
  return { entry, replay: false };
}
export function totals(records) {
  const rows = records.flatMap((record) => [
    ...(record.fine ? [{ caseId: record.id, kind: "fine", ...settlement(record.fine) }] : []),
    ...(record.rescue ? [{ caseId: record.id, kind: "rescue", ...settlement(record.rescue) }] : []),
  ]);
  return {
    rows,
    assessed: rows.reduce((sum, row) => sum + row.assessed, 0),
    received: rows.reduce((sum, row) => sum + row.received, 0),
    refunded: rows.reduce((sum, row) => sum + row.refunded, 0),
    pending: rows.reduce((sum, row) => sum + row.pending, 0),
    balance: rows.reduce((sum, row) => sum + row.balance, 0),
    refundDue: rows.reduce((sum, row) => sum + row.refundDue, 0),
    net: rows.reduce((sum, row) => sum + row.net, 0),
    netBalance: rows.reduce((sum, row) => sum + row.netBalance, 0),
  };
}
