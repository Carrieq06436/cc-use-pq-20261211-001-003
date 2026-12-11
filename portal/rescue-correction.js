import { button, el, field, form, input, panel, status, table, minute } from "./ui.js";
import { get } from "./api.js";

function refundTable(rescue) {
  if (!rescue.refunds.length) return status("尚无退款依据。");
  return table(
    "退款登记",
    ["金额", "状态", "登记", "确认付款"],
    rescue.refunds.map((row) => [row.amount, row.status === "completed" ? "已付款" : "待退", minute(row.declaredMinute), row.paidMinute == null ? "—" : minute(row.paidMinute)]),
  );
}
function view(record, revision, now, send) {
  const rescue = record.rescue;
  if (!rescue) return [status("尚未核定救援费用，无法进入更正。")];
  if (!rescue.corrected)
    return [
      form(
        [
          field("更正后救援费用", input("amount", rescue.assessed, { type: "number", min: 0, max: 5000000, required: true })),
          field("更正依据编号", input("reference", "COR-" + record.id, { required: true, maxlength: 80 })),
          field("更正说明", input("reason", "重复计算支援时长，按已核准金额更正", { required: true, maxlength: 150 })),
          field("更正生效时点", input("effectiveMinute", rescue.receipts.at(-1)?.effectiveMinute ?? now, { type: "number", min: 0, max: now, required: true })),
        ],
        "确认费用更正",
        (values) =>
          send({
            action: "correctRescue",
            actor: "rescue",
            id: record.id,
            revision,
            minute: now,
            amount: Number(values.amount),
            reference: values.reference,
            reason: values.reason,
            effectiveMinute: Number(values.effectiveMinute),
          }),
      ),
    ];
  const due = Math.max(1, rescue.refundDue - rescue.pending);
  return [
    table("更正后余额", ["原核定", "现核定", "实收", "待退", "已退", "净余额"], [[rescue.originalAmount, rescue.assessed, rescue.received, rescue.pending, rescue.refunded, rescue.netBalance]]),
    form(
      [
        field("退款凭据编号", input("reference", "REF-" + record.id, { required: true, maxlength: 70 })),
        field("待退金额", input("amount", due, { type: "number", min: 1, max: due, required: true })),
      ],
      "登记待退依据",
      (values) =>
        send({
          action: "refundRescue",
          actor: "rescue",
          id: record.id,
          revision,
          minute: now,
          reference: values.reference,
          amount: Number(values.amount),
        }),
    ),
    form([field("已实际付款的退款凭据", input("reference", "REF-" + record.id, { required: true, maxlength: 70 }))], "确认退款实际付款", (values) =>
      send({
        action: "confirmRefund",
        actor: "rescue",
        id: record.id,
        revision,
        minute: now,
        reference: values.reference,
      }),
    ),
    refundTable(rescue),
  ];
}
export async function openCorrection(target, record, revision, now, send, signal) {
  const area = el("div"),
    reload = button("重新读取本案更正状态");
  async function draw() {
    const latest = await get("case?id=" + record.id, { signal });
    if (signal.aborted) return;
    area.replaceChildren(panel(el("h2", {}, latest.id + " · 费用更正与退款"), ...view(latest, latest.revision, now, send)));
  }
  reload.addEventListener("click", draw);
  await draw();
  target.replaceChildren(el("div", { class: "toolbar" }, reload), area);
}
