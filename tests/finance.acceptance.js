import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import { createApp } from "../casework/server.js";
import { session } from "./browser-profile.js";

const button = (page, name) => page.getByRole("button", { name, exact: true });
async function start() {
  const server = createApp(resolve("dist", "split"));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { server, url: "http://127.0.0.1:" + server.address().port };
}
async function api(page, path, options) {
  return page.evaluate(
    async ([path, options]) => {
      const response = await fetch("/api/" + path, options);
      return { status: response.status, data: await response.json() };
    },
    [path, options],
  );
}
async function post(page, key, body) {
  return api(page, "action", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Operation-Id": key },
    body: JSON.stringify(body),
  });
}
const browser = await chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }),
  { server, url } = await start(),
  client = await session(browser, true);
try {
  const page = client.page;
  await client.step(
    "筹备：已部分到账的双项责任案卷",
    async () => {
      await page.goto(url + "/rescue");
      await page.getByRole("heading", { name: "救援核算", exact: true }).waitFor();
      await post(page, "finance-setup-0001", {
        action: "observe",
        actor: "ranger",
        revision: 0,
        minute: 490,
        source: "合成巡护",
        point: "M-A",
        observed: 480,
        summary: "合成步道边界线索",
        evidence: { name: "巡护摘要", kind: "field-note", body: "本地合成证据，不含实地坐标" },
      });
      await post(page, "finance-setup-0002", {
        action: "assess",
        actor: "county",
        id: "C0001",
        revision: 1,
        minute: 491,
        outcome: "substantiated",
        summary: "已核对合成材料",
        evidenceIds: ["E0001"],
      });
      await post(page, "finance-setup-0003", {
        action: "fine",
        actor: "county",
        id: "C0001",
        revision: 2,
        minute: 492,
        amount: 800,
        reference: "R-DEMO-1",
      });
      await post(page, "finance-setup-0004", {
        action: "cost",
        actor: "rescue",
        id: "C0001",
        revision: 3,
        minute: 493,
        amount: 9200,
        minutes: 125,
        operationId: "RES-DEMO-77",
      });
      await post(page, "finance-setup-0005", {
        action: "collectRescue",
        actor: "rescue",
        id: "C0001",
        revision: 4,
        minute: 494,
        amount: 5000,
        reference: "PAY-DEMO-1",
        effectiveMinute: 493,
      });
    },
    { navigation: true },
  );
  const list = await api(page, "cases");
  assert.equal(list.data.cases[0].rescue.received, 5000);
  assert.equal(list.data.cases[0].rescue.netBalance, 4200);
  assert.equal(list.data.cases[0].rescue.pending, 0);

  await client.step(
    "读取一：救援核算列表首屏",
    async () => {
      await page.goto(url + "/rescue");
      await page.getByRole("heading", { name: "救援核算", exact: true }).waitFor();
      await page.getByRole("table", { name: "待核算案卷" }).waitFor();
      assert.match(await page.locator("tr").filter({ hasText: "C0001" }).innerText(), /5000/);
      assert.equal(await page.getByText("已确认到账").count(), 0);
    },
    { navigation: true },
  );

  await client.step("读取二：进入本案并登记更正", async () => {
    await button(page, "核算 C0001").click();
    await page.getByRole("heading", { name: "C0001 · 救援费用核对" }).waitFor();
    await page.getByText("已收到账 1 笔").waitFor();
    await button(page, "进入救援费用更正").click();
    await page.getByRole("heading", { name: "C0001 · 费用更正与退款" }).waitFor();
    await page.getByLabel("更正后救援费用").fill("4000");
    await page.getByLabel("更正说明").fill("重复计算一段支援时长，按已核准金额更正");
    await page.getByLabel("更正生效时点").fill("493");
    await button(page, "确认费用更正").click();
    await page.getByText("已确认 · 第 6 版").waitFor();
    await page.getByRole("table", { name: "更正后余额" }).waitFor();
    const corrected = await api(page, "case?id=C0001");
    assert.equal(corrected.data.rescue.originalAmount, 9200);
    assert.equal(corrected.data.rescue.assessed, 4000);
    assert.equal(corrected.data.rescue.received, 5000);
    assert.equal(corrected.data.rescue.pending, 0);
    assert.equal(corrected.data.rescue.netBalance, -1000);
    assert.equal(corrected.data.rescue.receipts[0].amount, 5000);
    assert.equal(corrected.data.rescue.receipts[0].effectiveMinute, 493);
    await page.getByLabel("退款凭据编号").fill("REF-DEMO-1");
    await page.getByLabel("待退金额").fill("1000");
    await button(page, "登记待退依据").click();
    await page.getByText("已确认 · 第 7 版").waitFor();
    await button(page, "重新读取本案更正状态").click();
    await page.getByRole("table", { name: "退款登记" }).getByText("待退").waitFor();
    assert.match(await page.getByRole("table", { name: "退款登记" }).innerText(), /待退/);
    const pending = await api(page, "case?id=C0001");
    assert.equal(pending.data.rescue.pending, 1000);
    assert.equal(pending.data.rescue.refunded, 0);
    assert.equal(pending.data.rescue.net, 5000);
    await page.getByLabel("已实际付款的退款凭据").fill("REF-DEMO-1");
    await button(page, "确认退款实际付款").click();
    await page.getByText("已确认 · 第 8 版").waitFor();
    await button(page, "重新读取本案更正状态").click();
    await page.getByRole("table", { name: "退款登记" }).getByText("已付款").waitFor();
    assert.match(await page.getByRole("table", { name: "退款登记" }).innerText(), /已付款/);
  });

  await client.step(
    "读取三：主动查看原凭据",
    async () => {
      await page.goto(url + "/rescue");
      await page.getByRole("heading", { name: "救援核算", exact: true }).waitFor();
      await button(page, "核算 C0001").click();
      await page.getByRole("heading", { name: "C0001 · 救援费用核对" }).waitFor();
      await button(page, "查看原凭据").click();
      await page.getByRole("heading", { name: "C0001 · 完整费用依据 · 第 8 版" }).waitFor();
      const body = await page.locator("main").innerText();
      assert.match(body, /原核定金额[\s\S]*9200/);
      assert.match(body, /PAY-DEMO-1/);
      assert.match(body, /REF-DEMO-1/);
      assert.match(body, /已实际退款/);
      assert.match(body, /重复计算一段支援时长/);
      assert.match(body, /生效时点/);
    },
    { navigation: true },
  );

  const final = await api(page, "case?id=C0001");
  assert.equal(final.data.rescue.originalAmount, 9200);
  assert.equal(final.data.rescue.assessed, 4000);
  assert.equal(final.data.rescue.received, 5000);
  assert.equal(final.data.rescue.pending, 0);
  assert.equal(final.data.rescue.refunded, 1000);
  assert.equal(final.data.rescue.netBalance, 0);
  assert.equal(final.data.rescue.corrected, true);
  const money = (await api(page, "reconciliation")).data.financial;
  assert.equal(money.received, 5000);
  assert.equal(money.refunded, 1000);
  assert.equal(money.pending, 0);
  assert.equal(money.net, 4000);

  const profile = await client.finish();
  const listStep = profile.steps[1],
    correctionStep = profile.steps[2],
    basisStep = profile.steps[3];
  assert.ok(listStep.scripts.bytes > 0, "核算首屏应有脚本正文");
  assert.ok(listStep.scripts.bytes < 15 * 1024, "核算首屏脚本正文应低于 15 KiB: " + listStep.scripts.bytes);
  assert.equal(listStep.api.rows.some((row) => row.path === "/api/finance-basis"), false, "列表首屏不预读完整退款依据");
  assert.ok(correctionStep.api.rows.some((row) => row.path === "/api/action"), "更正与退款写入操作回执");
  assert.equal(correctionStep.api.rows.some((row) => row.path === "/api/finance-basis"), false, "进入更正阶段不预读完整凭据");
  assert.ok(basisStep.api.rows.some((row) => row.path === "/api/finance-basis"), "主动查证后才读取完整退款依据");
  assert.deepEqual(profile.errors, []);
  assert.ok(profile.steps.every((row) => !row.overflow));
  console.log(
    JSON.stringify(
      {
        chromium: browser.version(),
        firstScreenBytes: listStep.scripts.bytes,
        steps: profile.steps.map((row) => ({ title: row.title, ms: row.ms, scripts: row.scripts.bytes, api: row.api.count })),
      },
      null,
      2,
    ),
  );
} finally {
  await client.close();
  await new Promise((done) => server.close(done));
  await browser.close();
}
