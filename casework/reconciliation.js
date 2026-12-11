import { departments, stages } from "../intake/catalog.js";
import { integrity } from "./integrity.js";
import { settlement, totals } from "./financial.js";

function casesByStage(state) {
  const counts = Object.fromEntries(Object.keys(stages).map((stage) => [stage, 0]));
  for (const record of Object.values(state.cases)) counts[record.stage] = (counts[record.stage] ?? 0) + 1;
  return counts;
}
function accountability(state) {
  const rows = [];
  for (const record of Object.values(state.cases)) {
    if (record.assessment?.outcome !== "substantiated") continue;
    const view = (item) => (item ? settlement(item) : { assessed: null, received: 0, refunded: 0, pending: 0, balance: 0, refundDue: 0, net: 0, netBalance: null });
    rows.push({
      id: record.id,
      point: record.point,
      stage: record.stage,
      fine: view(record.fine),
      rescue: view(record.rescue),
      remedy: {
        required: Boolean(record.remedy),
        verified: record.remedy?.verified?.passed ?? null,
      },
      missing: [...(!record.fine ? ["行政处理"] : []), ...(!record.rescue ? ["救援费用"] : []), ...(!record.remedy ? ["整改要求"] : []), ...(record.remedy && !record.remedy.verified?.passed ? ["整改复查"] : [])],
    });
  }
  return rows;
}
function workload(state) {
  const pending = Object.fromEntries(Object.keys(departments).map((id) => [id, 0]));
  for (const record of Object.values(state.cases)) {
    if (record.stage === "signal") pending.ranger++;
    if (["signal", "investigating"].includes(record.stage)) pending.county++;
    if (record.stage === "dual" && !record.rescue) pending.rescue++;
    if (["remedy", "review"].includes(record.stage)) pending.oversight++;
  }
  return Object.entries(pending).map(([id, count]) => ({
    id,
    name: departments[id].name,
    count,
  }));
}
function rawMoney(state) {
  const records = Object.values(state.cases).flatMap((record) => [record.fine, record.rescue].filter(Boolean)),
    refunds = records.flatMap((item) => item.refunds ?? []),
    received = records.reduce((sum, item) => sum + (item.receipts ?? []).reduce((inner, row) => inner + row.amount, 0), 0),
    refunded = refunds.filter((row) => row.status === "completed").reduce((sum, row) => sum + row.amount, 0),
    pending = refunds.filter((row) => row.status === "pending").reduce((sum, row) => sum + row.amount, 0);
  return {
    received,
    refunded,
    pending,
    balance: records.reduce((sum, item) => {
      const analysed = item.corrections?.at(-1)?.amount ?? item.amount,
        got = (item.receipts ?? []).reduce((inner, row) => inner + row.amount, 0);
      return sum + Math.max(0, analysed - got);
    }, 0),
    refundDue: records.reduce((sum, item) => {
      const analysed = item.corrections?.at(-1)?.amount ?? item.amount,
        got = (item.receipts ?? []).reduce((inner, row) => inner + row.amount, 0),
        returned = (item.refunds ?? []).filter((row) => row.status === "completed").reduce((inner, row) => inner + row.amount, 0);
      return sum + Math.max(0, got - returned - analysed);
    }, 0),
  };
}
export function reconcile(state) {
  const money = totals(Object.values(state.cases)),
    direct = rawMoney(state),
    audit = integrity(state),
    stagesCount = casesByStage(state);
  const sum = Object.values(stagesCount).reduce((a, b) => a + b, 0);
  const mismatches = [];
  if (sum !== Object.keys(state.cases).length) mismatches.push("阶段案卷计数与案卷总数不符");
  if (direct.received !== money.received) mismatches.push("分项到账合计与记录不符");
  if (direct.refunded !== money.refunded) mismatches.push("分项退款合计与记录不符");
  if (direct.pending !== money.pending) mismatches.push("分项待退合计与记录不符");
  if (money.net !== direct.received - direct.refunded) mismatches.push("双项追偿净收与退款合计不符");
  if (money.assessed !== money.net + money.netBalance) mismatches.push("双项追偿净收、净余额与核定合计不符");
  if (money.refundDue !== direct.refundDue) mismatches.push("应退金额分项合计不符");
  if (money.pending > money.refundDue) mismatches.push("待退金额超过应退合计");
  if (money.balance !== direct.balance) mismatches.push("未收余额分项合计不符");
  if (audit.failed) mismatches.push("案卷证据或事件账本存在核验问题");
  return {
    revision: state.revision,
    minute: state.minute,
    consistent: mismatches.length === 0,
    mismatches,
    stages: stagesCount,
    accountability: accountability(state),
    workload: workload(state),
    financial: { ...money },
    integrity: audit,
  };
}
