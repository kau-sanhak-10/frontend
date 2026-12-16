import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

// 독립 로컬 브라우저·모의 응답만 사용한다. 실제 로그인·고객 API에는 접속하지 않는다.
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE_PATH
    ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href
    : "playwright"
);
const base = "http://127.0.0.1:35321";
const api = "http://127.0.0.1:35116";
const output = path.resolve(".next/owner-photo-refresh-qa");
await mkdir(output, { recursive: true });
const server = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "start",
    "--hostname",
    "127.0.0.1",
    "--port",
    "35321",
  ],
  { stdio: ["ignore", "pipe", "pipe"] },
);
let logs = "";
server.stdout.on("data", (data) => (logs += data));
server.stderr.on("data", (data) => (logs += data));
let browser;
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error(logs);
    try {
      ready = (await fetch(base)).ok;
    } catch {
      /* 준비 중 */
    }
    if (ready) break;
    await delay(200);
  }
  assert.ok(ready, logs);
  browser = await chromium.launch({
    headless: true,
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
  });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 600_000).toISOString();
  const owner = {
    ownerId: 42,
    businessName: "사진 갱신 테스트",
    approvalStatus: "APPROVED",
    status: "ACTIVE",
  };
  await context.addInitScript(
    ({ expiresAt }) => {
      sessionStorage.setItem(
        "ilro.owner.session",
        JSON.stringify({
          name: "시험",
          loginPhone: "01000000000",
          businessName: "사진 갱신 테스트",
          businessPhone: "01000000000",
          accessToken: "own_photo_refresh_test",
          expiresAt: Date.parse(expiresAt),
        }),
      );
    },
    { expiresAt },
  );
  let hasPhoto = false;
  let handlerMode = "AI";
  let reservation = null;
  let workCategory = null;
  const sent = [];
  let takeovers = 0;
  let failFirst = true;
  let failedMessageId;
  let failRead = false;
  let detailReads = 0;
  let photoReads = 0;
  let imageReads = 0;
  let reportReadFailure;
  await context.route("**/*", async (route) => {
    const request = route.request();
    const { origin, pathname } = new URL(request.url());
    if (origin === base) {
      if (pathname === "/owner/examples/boiler-example.png") imageReads++;
      return route.continue();
    }
    assert.equal(origin, api, "No external requests");
    const headers = {
      "access-control-allow-origin": base,
      "access-control-allow-methods": "GET, POST, PATCH, OPTIONS",
      "access-control-allow-headers": "authorization, content-type",
    };
    if (request.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    assert.equal(
      request.headers().authorization,
      "Bearer own_photo_refresh_test",
    );
    const reply = (result, status = 200) =>
      route.fulfill({
        status,
        headers,
        json: {
          success: status === 200,
          code: status === 200 ? "OK" : "UNAVAILABLE",
          message: "",
          result,
        },
      });
    if (pathname === "/api/v1/owner/reservations/71")
      return reply({
        ...reservation,
        version: 1,
        workCategory: "REPAIR",
        activeChange: null,
      });
    if (pathname === "/api/v1/owner/booking-settings")
      return reply({
        businessHours: Array.from({ length: 7 }, (_, i) => ({
          dayOfWeek: i + 1,
          openTime: "09:00",
          closeTime: "17:00",
          isClosed: false,
        })),
        lunchStart: "12:00",
        lunchEnd: "13:00",
        maxDailyVisits: null,
        bufferMinutes: 0,
        autoBookingEnabled: true,
        travelMode: "CAR",
      });
    if (pathname === "/api/v1/owner/schedule") {
      const q = new URL(request.url()).searchParams;
      const from = q.get("from"),
        to = q.get("to");
      return reply({
        from,
        to,
        days: [
          {
            date: from,
            blocks: [
              {
                blockId: 2,
                reason: null,
                startAt: from + "T14:00:00+09:00",
                endAt: from + "T15:00:00+09:00",
              },
            ],
            visits: [],
          },
        ],
      });
    }
    if (pathname === "/api/v1/owner/me")
      return reply({
        ...owner,
        ownerName: "시험",
        phone: "01000000000",
        autoBookingEnabled: false,
        intakePaused: false,
      });
    if (pathname === "/api/v1/owner/work-types")
      return reply({
        workTypes: ["REPAIR", "INSPECTION", "REPLACEMENT"].map(
          (workCategory, i) => ({
            workTypeId: i + 1,
            workCategory,
            durationMinutes: [60, 30, 120][i],
            isActive: true,
            autoBookingAllowed: false,
          }),
        ),
      });
    if (pathname === "/api/v1/owner/inquiries/14") {
      if (request.method() === "PATCH") {
        const { version, visitInfo } = request.postDataJSON();
        assert.equal(version, 1);
        assert.equal(visitInfo.phone, "01000002418");
        assert.equal(visitInfo.addressDetail, "가동 302호");
        assert.equal(visitInfo.accessNote, "경비실");
        workCategory = visitInfo.workCategory;
      }
      detailReads++;
      if (failRead) {
        failRead = false;
        await reply(null, 503);
        reportReadFailure?.();
        return;
      }
      const field = {
        required: false,
        value: null,
        source: null,
        status: "UNCONFIRMED",
        unconfirmedReason: "NOT_PROVIDED",
        photoId: null,
        messageId: null,
        updatedAt: null,
        history: [],
      };
      return reply({
        inquiryId: 14,
        status: reservation
          ? "BOOKED"
          : handlerMode === "AI" && !workCategory
            ? "OWNER_CHECK"
            : "COLLECTING",
        handlerMode,
        safetyFlag: false,
        ownerCheckReason:
          reservation || workCategory || handlerMode === "OWNER"
            ? null
            : "REQUIRED_INFO_MISSING",
        version: workCategory ? 2 : 1,
        visitInfo: {
          name: "김예시",
          phone: "01000002418",
          address: "경기 고양시 덕양구 화전로 24",
          addressDetail: "가동 302호",
          lat: 37.6,
          lng: 126.9,
          accessNote: "경비실",
          workCategory,
        },
        reservation,
        aiSummary: null,
        createdAt,
        fields: [
          {
            ...field,
            fieldKey: "manufacturer",
            value: "린나이",
            source: "CUSTOMER",
            status: "CONFIRMED",
            unconfirmedReason: null,
            history: [{ value: "귀뚜라미", source: "CUSTOMER", createdAt }],
          },
          {
            ...field,
            fieldKey: "controller_model",
            value: "RC-800",
            source: "OWNER",
            status: "CONFIRMED",
            unconfirmedReason: null,
            history: [{ value: "RC-700", source: "PHOTO", createdAt }],
          },
          {
            ...field,
            fieldKey: "symptom",
            required: true,
            value: "온수 고장 문의",
            source: "CUSTOMER",
            status: "CONFIRMED",
            unconfirmedReason: null,
            updatedAt: createdAt,
          },
        ],
        photos: hasPhoto ? [{ photoId: 9, messageId: 2 }] : [],
      });
    }
    if (pathname === "/api/v1/owner/inquiries/14/takeover") {
      takeovers++;
      if (failFirst) {
        failFirst = false;
        return reply(null, 503);
      }
      handlerMode = "OWNER";
      return reply({ inquiryId: 14, handlerMode, status: "BOOKED" });
    }
    if (
      pathname === "/api/v1/owner/inquiries/14/messages" &&
      request.method() === "POST"
    ) {
      assert.equal(handlerMode, "OWNER");
      if (!failedMessageId) {
        failedMessageId = request.postDataJSON().clientMsgId;
        return reply(null, 503);
      }
      assert.equal(request.postDataJSON().clientMsgId, failedMessageId);
      const message = {
        messageId: 3,
        sender: "OWNER",
        content: request.postDataJSON().content,
        photoIds: [],
        createdAt,
        deliveryStatus: "SENT",
      };
      sent.push(message);
      return reply(message);
    }
    if (pathname === "/api/v1/owner/inquiries/14/messages")
      return reply({
        messages: [
          {
            messageId: 1,
            sender: "AI",
            content: "안녕하세요. 보일러에 어떤 문제가 있는지 알려 주세요.",
            photoIds: [],
            createdAt,
          },
          {
            messageId: 2,
            sender: "CUSTOMER",
            content: "온수가 안 나와요",
            photoIds: hasPhoto ? [9] : [],
            createdAt,
          },
          ...sent,
        ],
        hasMore: false,
      });
    if (pathname === "/api/v1/owner/inquiries/14/photos/9/url") {
      photoReads++;
      return reply({
        photoId: 9,
        url: `${base}/owner/examples/boiler-example.png?signature=${photoReads}`,
        expiresAt,
      });
    }
    throw new Error(`Unexpected API: ${pathname}`);
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${base}/owner/inquiries/14`);
  await page.getByText("사진 없음", { exact: true }).waitFor();
  await page.getByRole("heading", { name: "접수 #14" }).waitFor();
  const tools = page.getByRole("navigation", { name: "접수 처리" });
  assert.equal(await tools.locator("a,button").count(), 4);
  await tools.getByRole("button", { name: "안전 확인" }).click();
  await page
    .getByRole("dialog", { name: "안전 확인" })
    .getByRole("button", { name: "닫기" })
    .click();
  assert.equal(takeovers, 0);
  await tools.getByRole("button", { name: "시간 변경" }).click();
  const unbooked = page.getByRole("dialog", { name: "시간 변경" });
  await unbooked
    .getByText("아직 확정된 예약이 없어요.")
    .waitFor({ timeout: 3500 });
  await unbooked.getByRole("link", { name: "이 문의로 예약 잡기" }).waitFor();
  await unbooked.getByRole("button", { name: "닫기" }).click();
  assert.equal(await page.getByText(/처음 받은 값|고치기 전/).count(), 0);
  await page.getByRole("button", { name: /제조사/ }).click();
  assert.equal(
    await page.getByText("처음 받은 값: 귀뚜라미", { exact: true }).count(),
    1,
    "A customer correction must not be attributed to the owner",
  );
  const closeInfo = page
    .getByRole("dialog", { name: "접수 정보 상세" })
    .getByRole("button", { name: "닫기" });
  await closeInfo.click();
  await page.getByRole("button", { name: /조절기 모델/ }).click();
  assert.equal(
    await page
      .getByText("사장님이 고친 값이에요 · 고치기 전: RC-700", { exact: true })
      .count(),
    1,
  );
  await closeInfo.click();
  hasPhoto = true;
  await page
    .getByAltText("고객 사진 1", { exact: true })
    .waitFor({ timeout: 12_000 });
  await page
    .getByAltText("고객 사진 1", { exact: true })
    .evaluate((img) => img.decode());
  assert.ok(photoReads > 0);
  const firstImageReads = imageReads;
  assert.equal(await page.getByText("사진 없음", { exact: true }).count(), 0);
  const failure = new Promise((resolve) => (reportReadFailure = resolve));
  failRead = true;
  await Promise.race([
    failure,
    delay(12_000).then(() => {
      throw new Error("No background refresh after failure");
    }),
  ]);
  assert.equal(
    await page.getByAltText("고객 사진 1", { exact: true }).count(),
    1,
  );
  await page.evaluate(() =>
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    }),
  );
  const readsWhileVisible = detailReads;
  await delay(5500);
  assert.equal(detailReads, readsWhileVisible, "Hidden page must not poll");
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await delay(1000);
  assert.equal(imageReads, firstImageReads, "Valid photo URL must be reused");
  await page.screenshot({
    path: path.join(output, "detail-mobile.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 940 });
  await page.screenshot({ path: path.join(output, "receipt.png") });
  await tools.getByRole("button", { name: "작업 확인" }).click();
  const taskPanel = page.getByRole("dialog", { name: "작업 확인" });
  await taskPanel.getByRole("radio", { name: /수리/ }).check({ timeout: 4500 });
  await page.screenshot({ path: path.join(output, "work.png") });
  await taskPanel.getByRole("button", { name: "작업 유형 저장" }).click();
  await taskPanel.waitFor({ state: "hidden", timeout: 4500 });
  assert.equal(workCategory, "REPAIR");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({
    path: path.join(output, "detail-desktop.png"),
    fullPage: true,
  });
  hasPhoto = false;
  await page.getByRole("link", { name: "직접 상담", exact: true }).click();
  await page
    .getByRole("heading", { name: "고객과 대화", exact: true })
    .waitFor();
  await page.getByText("온수가 안 나와요", { exact: true }).waitFor();
  await page.setViewportSize({ width: 320, height: 480 });
  const profile = page.locator('main > [role="status"]');
  await profile.getByText("덕구", { exact: true }).waitFor();
  const composer = page.getByLabel("고객에게 보낼 답장");
  const manage = page.getByRole("button", { name: "응대 메뉴" });
  const takeover = page.getByRole("button", { name: "직접 응대하기" });
  await takeover.waitFor();
  assert.equal(await composer.count(), 0);
  const top = await profile.boundingBox();
  assert.equal(
    await page.getByAltText("고객 사진 1", { exact: true }).count(),
    0,
  );
  handlerMode = "OWNER";
  hasPhoto = true;
  await page
    .getByAltText("고객 사진 1", { exact: true })
    .waitFor({ timeout: 12_000 });
  await profile.getByText("사장님과 직접 상담 중").waitFor();
  assert.equal(await page.getByText(/직접 상담 중/).count(), 1);
  await composer.waitFor();
  assert.equal(await takeover.count(), 0);
  await manage.click();
  await page.getByRole("button", { name: "덕구에게 다시 맡기기" }).waitFor();
  await page.keyboard.press("Escape");
  const feed = page.getByRole("list", { name: "대화 내용" }).locator("..");
  await feed.evaluate((el) => (el.scrollTop = 0));
  const inputPosition = await composer.boundingBox();
  await feed.evaluate((el) => (el.scrollTop = el.scrollHeight));
  assert.ok(await feed.evaluate((el) => el.scrollTop > 0));
  assert.deepEqual(await composer.boundingBox(), inputPosition);
  assert.deepEqual(await profile.boundingBox(), top);
  await page.screenshot({ path: path.join(output, "owner-chat-scrolled.png") });
  handlerMode = "AI";
  const tomorrow = new Date(Date.now() + 33 * 3600000)
    .toISOString()
    .slice(0, 10);
  reservation = {
    reservationId: 71,
    status: "CONFIRMED",
    startAt: tomorrow + "T10:00:00+09:00",
    endAt: tomorrow + "T11:00:00+09:00",
  };
  await page.goto(`${base}/owner/inquiries/14`);
  assert.equal(
    await tools.getByRole("link", { name: "시간 변경" }).getAttribute("href"),
    "/owner/schedule?change=71&receipt=14",
  );
  await page.locator("aside img").evaluate((img) => img.decode());
  await page.screenshot({ path: path.join(output, "detail-small.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(output, "detail-booked.png") });
  await tools.getByRole("link", { name: "시간 변경" }).click();
  const slot = (name) => page.getByRole("button", { name, exact: true });
  await slot("10:00").waitFor({ timeout: 5500 });
  await slot("30분 단위").click();
  for (const time of ["10:00", "11:30", "12:00", "14:00", "변경 시간 제안"])
    assert.ok(await slot(time).isDisabled(), time);
  await slot("간단히 보기").click();
  await slot("15:00").click();
  assert.ok(await slot("변경 시간 제안").isEnabled());
  await page.screenshot({ path: path.join(output, "time-mobile.png") });
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.screenshot({ path: path.join(output, "time-desktop.png") });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.getByRole("button", { name: /요일/ }).last().click();
  await slot("10:00").waitFor();
  assert.ok(await slot("변경 시간 제안").isDisabled());
  assert.ok(await slot("10:00").isEnabled());
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await slot("취소").click();
  await page.getByRole("heading", { name: "접수 #14" }).waitFor();
  await page.getByRole("link", { name: "직접 상담" }).click();
  await profile.getByText("덕구", { exact: true }).waitFor();
  await page.getByRole("link", { name: "변경 시간 제안" }).waitFor();
  await page.getByRole("button", { name: "시간 조율" }).click();
  assert.match(await composer.inputValue(), /방문 시간/);
  assert.equal(handlerMode, "AI");
  await composer.fill("화요일 오후 2시에 방문드려도 괜찮을까요?");
  assert.equal(await takeover.count(), 0);
  assert.equal(takeovers, 0);
  await manage.click();
  await page.getByRole("button", { name: "문의 종료" }).click();
  const confirm = page.getByRole("group", { name: "문의 종료 확인" });
  await confirm.getByText(/방문 예약은 취소되지 않고/).waitFor();
  assert.ok(
    await page
      .getByRole("button", { name: "보내기", exact: true })
      .isDisabled(),
  );
  await confirm.getByRole("button", { name: "취소" }).click();
  assert.equal(
    await composer.inputValue(),
    "화요일 오후 2시에 방문드려도 괜찮을까요?",
  );
  await page.getByRole("button", { name: "보내기", exact: true }).click();
  await page.getByText(/전송 실패/).waitFor();
  assert.equal(sent.length, 0);
  await page.getByRole("button", { name: "다시 보내기" }).click();
  await page.getByText(/직접 응대로 전환됐어요/).waitFor();
  await manage.click();
  await page.getByRole("button", { name: "직접 응대 마치기" }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "다시 보내기" }).click();
  await page
    .getByRole("list", { name: "대화 내용" })
    .getByText("화요일 오후 2시에 방문드려도 괜찮을까요?", { exact: true })
    .waitFor();
  assert.equal(sent.length, 1);
  assert.equal(takeovers, 2, "전환 실패 후 한 번만 재시도");
  assert.equal(
    await page
      .getByRole("link", { name: "변경 시간 제안" })
      .getAttribute("href"),
    "/owner/schedule?change=71&receipt=14&from=chat",
  );
  await page.screenshot({ path: path.join(output, "booked-chat.png") });
  await page.goto(base);
  const readsBeforeUnmountWait = detailReads;
  await delay(5500);
  assert.equal(
    detailReads,
    readsBeforeUnmountWait,
    "Unmounted page must not poll",
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS: correct customer/owner history labels; later photo appears in detail/chat without reload; transient failure preserves photo; hidden/unmounted polling stops",
  );
} finally {
  await browser?.close();
  server.kill();
}
