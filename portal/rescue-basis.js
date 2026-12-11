import { button, el, field, form, input, panel, status, table, minute } from "./ui.js";
import { get, query } from "./api.js";

function basisBlock(data) {
  const rescue = data.rescue;
  if (!rescue) return [status("该案卷尚无救援费用核定。")];
  const corrections = rescue.corrections.map((row) => [minute(row.effectiveMinute), row.previous + " → " + row.amount, row.reference, row.reason, row.department]);
  const receipts = rescue.receipts.map((row) => [row.reference, row.amount, minute(row.effectiveMinute), row.department]);
  const refunds = rescue.refunds.map((row) => [
    row.reference,
    row.amount,
    row.status === "completed" ? "已实际退款 · " + minute(row.paidMinute) : "待退 · " + minute(row.declaredMinute),
    row.confirmedBy ?? "—",
  ]);
  return [
    table("原核定依据", ["字段", "值"], [
      ["核定岗位", rescue.department],
      ["救援行动编号", rescue.operationId],
      ["核定时长", rescue.minutes + " 分钟"],
      ["原核定金额", rescue.originalAmount],
      ["核定时点", minute(rescue.minute)],
    ]),
    corrections.length ? table("费用更正依据", ["生效时点", "原→更正", "更正依据编号", "说明", "部门"], corrections) : status("尚无费用更正登记。"),
    table("已确认到账原凭据", ["凭据", "金额", "生效时点", "登记部门"], receipts),
    refunds.length ? table("退款凭据", ["凭据", "金额", "状态", "确认部门"], refunds) : status("尚无退款凭据。"),
  ];
}
export async function openBasis(target, id, version, signal) {
  const area = el("div"),
    reload = button("重新读取完整依据");
  let busy = false;
  async function load() {
    if (busy) return;
    busy = true;
    reload.disabled = true;
    try {
      const data = await get("finance-basis?" + query({ id, version }), { signal });
      if (!signal.aborted) area.replaceChildren(panel(el("h2", {}, id + " · 完整费用依据 · 第 " + data.revision + " 版"), ...basisBlock(data)));
    } catch (error) {
      if (!signal.aborted) area.replaceChildren(status(error.message, true));
    } finally {
      busy = false;
      reload.disabled = false;
    }
  }
  reload.addEventListener("click", load);
  target.replaceChildren(el("div", { class: "toolbar" }, reload), area);
  await load();
}
