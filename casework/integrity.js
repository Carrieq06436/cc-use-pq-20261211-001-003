import { seal } from "../intake/evidence.js";
import { departments, stages } from "../intake/catalog.js";
import { settlement, totals } from "./financial.js";

function recordCheck(record) {
  const issues = [];
  if (record.evidenceSeal !== seal(record)) issues.push("证据摘要与当前案卷不一致");
  if (record.assessment && record.assessment.seal !== record.evidenceSeal) issues.push("调查依据封印已变化");
  const money = (item, label) => {
    if (!item) return;
    const value = settlement(item);
    if (value.net > Math.max(item.amount, value.assessed)) issues.push(label + "净收超过核定金额");
    if (value.pending > value.refundDue) issues.push(label + "待退登记超过应退金额");
  };
  money(record.fine, "行政");
  money(record.rescue, "救援");
  if (record.stage === "remedy" && (!record.fine || !record.rescue || !record.remedy)) issues.push("整改阶段缺少双责任或整改要求");
  if (record.stage === "closed" && !record.review) issues.push("闭环案卷缺少监督复核结论");
  if (record.assessment?.outcome === "substantiated" && (!record.fine || !record.rescue)) issues.push("属实案卷缺少双项责任核定");
  return { id: record.id, ok: issues.length === 0, issues };
}
export function integrity(state) {
  const records = Object.values(state.cases).map(recordCheck),
    events = [];
  for (let index = 0; index < state.events.length; index++) {
    const event = state.events[index];
    if (event.sequence !== index + 1) events.push({ sequence: event.sequence, issue: "事件版次不连续" });
    if (!departments[event.actor] && event.action !== "tick") events.push({ sequence: event.sequence, issue: "事件部门未知" });
    if (event.minute < 0 || event.minute > 1440) events.push({ sequence: event.sequence, issue: "事件时点超范围" });
    if (event.id && !state.cases[event.id]) events.push({ sequence: event.sequence, issue: "事件指向不存在案卷" });
  }
  const money = totals(Object.values(state.cases));
  return {
    revision: state.revision,
    checked: records.length,
    failed: records.filter((row) => !row.ok).length + events.length,
    records: records.filter((row) => !row.ok),
    events,
    money: {
      assessed: money.assessed,
      received: money.received,
      balance: money.balance,
    },
  };
}
export function closeReadiness(record) {
  const checks = [
    ["调查结论", Boolean(record.assessment)],
    ["双项核定", record.assessment?.outcome !== "substantiated" || Boolean(record.fine && record.rescue)],
    ["整改要求", record.assessment?.outcome !== "substantiated" || Boolean(record.remedy)],
    ["整改复查", record.assessment?.outcome !== "substantiated" || record.remedy?.verified?.passed === true],
  ];
  return { ready: checks.every(([, ok]) => ok), checks };
}
export function stageMovement(state) {
  return Object.entries(stages).map(([stage, name]) => ({
    stage,
    name,
    cases: Object.values(state.cases).filter((row) => row.stage === stage).length,
    lastChange: state.events.filter((event) => event.stage === stage).at(-1)?.sequence ?? null,
  }));
}
