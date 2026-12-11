import { button, el, metrics, status, table, minute } from "./ui.js";
import { get, submitter } from "./api.js";

export async function show(root, signal) {
  const feedback = el("div", { "aria-live": "polite" }),
    content = el("div"),
    editorArea = el("div"),
    view = { id: null, panel: null };
  let version = 0,
    now = 0;
  const sender = submitter({ feedback, signal, onSuccess: refresh });
  async function openEditor(id) {
    const { openEditor: open } = await import("./rescue-editor.js");
    await open(editorArea, id, now, sender.send, signal, view);
  }
  async function refresh() {
    const serial = ++version;
    const [cases, departments] = await Promise.all([get("cases", { signal }), get("departments", { signal })]);
    if (signal.aborted || serial !== version) return;
    now = cases.minute;
    const rows = cases.cases.filter((row) => row.stage === "dual" || row.rescue);
    content.replaceChildren(
      metrics([
        ["待核救援", cases.cases.filter((row) => row.stage === "dual" && !row.rescue).length],
        ["待退合计", cases.cases.reduce((sum, row) => sum + (row.rescue?.pending ?? 0), 0)],
        ["当前时点", minute(cases.minute)],
        ["岗位", departments.departments.find((row) => row.id === "rescue").name],
      ]),
      table(
        "待核算案卷",
        ["案号", "风险点", "调查结论", "现核定", "实收", "待退", "净余额", "操作"],
        rows.map((row) => {
          const open = button("核算 " + row.id);
          open.addEventListener("click", () => openEditor(row.id).catch((error) => feedback.replaceChildren(status(error.message, true))));
          return [
            row.id,
            row.point,
            row.assessment?.outcome,
            row.rescue?.assessed ?? "待核",
            row.rescue?.received ?? 0,
            row.rescue?.pending ?? 0,
            row.rescue?.netBalance ?? "—",
            open,
          ];
        }),
      ),
      editorArea,
    );
    if (view.id && cases.cases.some((row) => row.id === view.id)) await openEditor(view.id);
  }
  root.replaceChildren(el("h1", {}, "救援核算"), feedback, content);
  await refresh();
}
