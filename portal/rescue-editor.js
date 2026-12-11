import { button, el, field, form, input, panel, status, table, minute } from "./ui.js";
import { get } from "./api.js";

const columns = ["原核定", "现核定", "实收", "待退", "已退", "净余额"];
function cashTable(rescue) {
  return table("核定与余额", columns, [[rescue.originalAmount, rescue.assessed, rescue.received, rescue.pending, rescue.refunded, rescue.netBalance]]);
}
function receiptForm(record, now, send) {
  const rescue = record.rescue,
    limit = Math.max(rescue.balance, rescue.originalAmount - rescue.received);
  if (limit === 0) return status("核定金额已全部到账；如已核准更正，请进入更正登记待退与实际退款。");
  return form(
    [
      field("到账凭据", input("reference", "PAY-" + record.id, { required: true, maxlength: 70 })),
      field("到账金额", input("amount", rescue.balance || limit, { type: "number", min: 1, max: limit, required: true })),
      field("到账生效时点", input("effectiveMinute", now, { type: "number", min: 0, max: now, required: true })),
    ],
    "登记救援费用到账",
    (values) =>
      send({
        action: "collectRescue",
        actor: "rescue",
        id: record.id,
        revision: record.revision,
        minute: now,
        reference: values.reference,
        amount: Number(values.amount),
        effectiveMinute: Number(values.effectiveMinute),
      }),
  );
}
function costForm(record, now, send) {
  if (record.rescue) return null;
  return form(
    [
      field("合成救援行动编号", input("operationId", "RES-DEMO-01", { required: true, maxlength: 60 })),
      field("救援时长（分钟）", input("minutes", 45, { type: "number", min: 0, max: 10000, required: true })),
      field("核定费用", input("amount", 0, { type: "number", min: 0, max: 5000000, required: true })),
    ],
    "确认救援核算",
    (values) =>
      send({
        action: "cost",
        actor: "rescue",
        id: record.id,
        revision: record.revision,
        minute: now,
        operationId: values.operationId,
        minutes: Number(values.minutes),
        amount: Number(values.amount),
      }),
  );
}
async function loadPanel(extra, record, now, send, signal, panelName) {
  try {
    if (panelName === "basis") {
      const { openBasis } = await import("./rescue-basis.js");
      await openBasis(extra, record.id, record.revision, signal);
    } else if (panelName === "correction") {
      const { openCorrection } = await import("./rescue-correction.js");
      await openCorrection(extra, record, record.revision, now, send, signal);
    }
  } catch (error) {
    if (!signal.aborted) extra.replaceChildren(status(error.message, true));
  }
}
export function render(record, now, send, signal, view) {
  const extra = el("div"),
    correction = button("进入救援费用更正"),
    basis = button("查看原凭据");
  correction.addEventListener("click", async () => {
    correction.disabled = true;
    view.panel = "correction";
    await loadPanel(extra, record, now, send, signal, "correction");
    correction.disabled = false;
  });
  basis.addEventListener("click", async () => {
    basis.disabled = true;
    view.panel = "basis";
    await loadPanel(extra, record, now, send, signal, "basis");
    basis.disabled = false;
  });
  if (record.rescue && view.panel) loadPanel(extra, record, now, send, signal, view.panel);
  return panel(
    el("h2", {}, record.id + " · 救援费用核对"),
    el("p", {}, record.assessment?.summary),
    costForm(record, now, send),
    record.rescue ? cashTable(record.rescue) : null,
    record.rescue ? el("p", { class: "muted" }, "已收到账 " + record.rescue.receiptCount + " 笔 · 退款凭据 " + record.rescue.refundCount + " 笔") : null,
    record.rescue ? el("div", { class: "toolbar" }, correction, basis) : null,
    record.rescue ? receiptForm(record, now, send) : null,
    extra,
  );
}
export async function openEditor(target, id, now, send, signal, view) {
  view.id = id;
  const record = await get("case?id=" + id, { signal });
  if (signal.aborted) return;
  target.replaceChildren(render(record, now, send, signal, view));
}
