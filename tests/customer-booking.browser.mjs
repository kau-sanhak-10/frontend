import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE_PATH
    ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href
    : "playwright"
);
const base = process.env.PREVIEW_BASE_URL ?? "http://127.0.0.1:35115";
const browser = await chromium.launch({
  headless: true,
  channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
});
const errors = [];
const shots = ".impeccable/review";
await mkdir(shots, { recursive: true });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.on("pageerror", (e) => errors.push(e.message));
  // Preview must never call the booking API, send SMS, or use authenticated business data.
  const unexpectedRequests = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin !== base || url.pathname.startsWith("/api/"))
      unexpectedRequests.push(request.url());
  });
  async function open(scene = "normal") {
    await page.goto(`${base}/customer/booking-preview?scene=${scene}`);
  }
  async function select() {
    const slot = page.getByRole("radio").first();
    await slot.check();
    assert.equal(await slot.isChecked(), true);
    await page.getByText("선택됨", { exact: true }).waitFor();
    await page
      .getByRole("button", { name: "선택한 시간 확인", exact: true })
      .click();
    await page.getByRole("heading", { name: "예약 전 마지막 확인" }).waitFor();
    assert.equal(await page.getByText(/예약번호/).count(), 0);
    assert.equal(
      await page.getByText("방문 예약이 확정됐어요", { exact: true }).count(),
      0,
    );
  }
  async function finish() {
    await page
      .getByRole("button", { name: "이 시간으로 예약 확정", exact: true })
      .click();
  }
  async function verify() {
    await page
      .getByRole("button", { name: "인증번호 받기", exact: true })
      .click();
    await page.getByLabel("문자 인증번호").fill("123456");
    await page
      .getByRole("button", { name: "인증번호 확인", exact: true })
      .click();
  }
  await open();
  assert.equal(
    await page
      .getByRole("button", { name: "선택한 시간 확인", exact: true })
      .isDisabled(),
    true,
  );
  await page.getByRole("radio").first().waitFor();
  for (const width of [320, 390, 430, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    if (width === 390 || width === 1440)
      await page.screenshot({
        path: `${shots}/booking-${width}.png`,
        fullPage: true,
      });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await select();
  await page.screenshot({
    path: `${shots}/booking-review.png`,
    fullPage: true,
  });
  await finish();
  await page.getByRole("heading", { name: "방문 예약이 확정됐어요" }).waitFor();
  await page.getByText(/확정 요청 1회 · 요청 식별자 1개/).waitFor();
  await page.getByRole("button", { name: "예약 상세·변경·취소" }).click();
  await page.getByRole("heading", { name: "예약 상세" }).waitFor();
  await open();
  await page.getByText(/원하는 시간대가 없으신가요/).waitFor();
  await page.getByRole("button", { name: "이전 화면" }).click();
  await page.getByRole("heading", { name: "상담으로 돌아왔어요" }).waitFor();
  await open("unverified");
  await select();
  assert.equal(
    await page
      .getByRole("button", { name: "이 시간으로 예약 확정", exact: true })
      .isDisabled(),
    true,
  );
  await page.getByText("010-••••-4321", { exact: true }).waitFor();
  await page.screenshot({
    path: `${shots}/booking-review-otp.png`,
    fullPage: true,
  });
  await verify();
  await finish();
  await page.getByRole("heading", { name: "방문 예약이 확정됐어요" }).waitFor();
  await open("network");
  await select();
  await finish();
  await page
    .getByRole("button", { name: "예약 결과 다시 확인", exact: true })
    .click();
  await page.getByRole("heading", { name: "방문 예약이 확정됐어요" }).waitFor();
  await page.getByText(/확정 요청 2회 · 요청 식별자 1개/).waitFor();
  await open("key-reused");
  await select();
  await finish();
  await page.getByText(/예약 요청 정보를 다시 확인해야 해요/).waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "예약 결과 다시 확인", exact: true })
      .count(),
    0,
  );
  assert.equal(
    await page
      .getByRole("button", { name: "선택한 시간 확인", exact: true })
      .isDisabled(),
    true,
  );
  await page
    .getByRole("button", { name: "가능시간 다시 불러오기", exact: true })
    .click();
  await select();
  await finish();
  await page.getByRole("heading", { name: "방문 예약이 확정됐어요" }).waitFor();
  await page.getByText(/확정 요청 2회 · 요청 식별자 2개/).waitFor();
  await open("phone-expired");
  await select();
  await finish();
  await page.getByText(/예약을 확정하려면 휴대전화 인증이 필요해요/).waitFor();
  await page.getByRole("heading", { name: "예약 전 마지막 확인" }).waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "이 시간으로 예약 확정", exact: true })
      .isDisabled(),
    true,
  );
  await verify();
  await finish();
  await page.getByRole("heading", { name: "방문 예약이 확정됐어요" }).waitFor();
  await page
    .getByText(/확정 요청 2회 · 요청 식별자 1개 · 예시 인증 1회/)
    .waitFor();
  await open("conflict");
  await select();
  await finish();
  await page
    .getByRole("heading", { name: "이 시간은 방금 예약됐어요" })
    .waitFor();
  await page.screenshot({
    path: `${shots}/booking-conflict.png`,
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "다른 시간 선택", exact: true })
    .click();
  await select();
  await finish();
  await page.getByRole("heading", { name: "방문 예약이 확정됐어요" }).waitFor();
  for (const scene of ["empty", "owner", "safety", "expired"]) {
    await open(scene);
    await page.getByRole("heading", { name: "방문시간 선택" }).waitFor();
    await page
      .getByText(
        scene === "empty"
          ? "이날은 가능한 시간이 없어요."
          : scene === "owner"
            ? "이 업체는 사장님이 방문시간을 확인해 드려요."
            : scene === "safety"
              ? "안전 확인이 필요해 사장님 확인 후 안내해 드려요."
              : "상담 접근 권한을 확인해 주세요. 입력한 내용은 남겨 뒀어요.",
        { exact: true },
      )
      .waitFor();
    assert.equal(await page.getByRole("radio").count(), 0);
  }
  await open("handoff-error");
  await page
    .getByRole("button", { name: "상담에서 사장님께 문의하기", exact: true })
    .click();
  await page.getByRole("heading", { name: "방문시간 상담" }).waitFor();
  const handoff = page.getByRole("button", {
    name: "희망 시간 전달",
    exact: true,
  });
  assert.equal(await handoff.isDisabled(), true);
  await page
    .getByLabel("방문 가능한 날짜")
    .fill(new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10));
  await page.getByLabel("원하는 시간대").selectOption("오후");
  await page.screenshot({
    path: `${shots}/booking-handoff.png`,
    fullPage: true,
  });
  await handoff.click();
  await page
    .getByRole("alert")
    .getByText(/사장님 상담은 요청됐지만/)
    .waitFor();
  assert.equal(
    await page.getByRole("heading", { name: "희망 시간을 전달했어요" }).count(),
    0,
  );
  await handoff.click();
  await page.getByRole("heading", { name: "희망 시간을 전달했어요" }).waitFor();
  await page
    .getByText("아직 방문 예약은 확정되지 않았어요.", { exact: true })
    .waitFor();
  await page.getByText(/희망 시간 전달 1회/).waitFor();
  await page.screenshot({
    path: `${shots}/booking-handoff-sent.png`,
    fullPage: true,
  });
  await open("loading");
  await page.getByText(/업체 일정과 이동시간을 확인하고 있어요/).waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "선택한 시간 확인", exact: true })
      .isDisabled(),
    true,
  );
  await page.screenshot({
    path: `${shots}/booking-loading.png`,
    fullPage: true,
  });
  await open("load-error");
  await page
    .getByRole("button", { name: "다시 불러오기", exact: true })
    .click();
  await page.getByRole("radio").first().waitFor();
  await open("notification");
  await select();
  await finish();
  await page.getByRole("heading", { name: "방문 예약이 확정됐어요" }).waitFor();
  await page.getByText(/예약은 확정됐어요. 안내 문자/).waitFor();
  await page.screenshot({
    path: `${shots}/booking-notification.png`,
    fullPage: true,
  });
  await open("existing");
  await select();
  await finish();
  await page
    .getByRole("button", { name: "기존 예약 확인", exact: true })
    .click();
  await page.getByRole("heading", { name: "방문 예약이 확정됐어요" }).waitFor();
  await open("existing-error");
  await select();
  await finish();
  const lookup = page.getByRole("button", {
    name: "기존 예약 확인",
    exact: true,
  });
  await lookup.click();
  await page.getByText(/기존 예약을 불러오지 못했어요/).waitFor();
  await page.screenshot({
    path: `${shots}/booking-existing-lookup-error.png`,
    fullPage: true,
  });
  assert.equal(
    await page
      .getByRole("button", { name: "이 시간으로 예약 확정", exact: true })
      .count(),
    0,
  );
  await page.getByText(/확정 요청 1회 .*기존 예약 조회 1회/).waitFor();
  await lookup.click();
  await page.getByRole("heading", { name: "방문 예약이 확정됐어요" }).waitFor();
  await page.getByText(/확정 요청 1회 .*기존 예약 조회 2회/).waitFor();
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpectedRequests, []);
  console.log(
    "PASS: booking selection/review/auth gate/confirmation, same-key retry, conflict, existing-lookup failure/retry without new confirmation, notification, empty/blocked/errors, 4 widths; no cross-origin or same-origin API requests",
  );
} finally {
  await browser.close();
}
