import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const web = process.env.OWNER_TEST_WEB || "http://127.0.0.1:35232";
const api = process.env.OWNER_TEST_API || "http://127.0.0.1:35231";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE_PATH
    ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href
    : "playwright"
);
const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL || "chrome",
});
let finish;
const unblock = new Promise((resolve) => (finish = resolve));
const prefs = {
  NEW_RESERVATION: true,
  NEEDS_CHECK: true,
  CHANGE: true,
  CANCEL: true,
};
const read = new Set();
let failRead = true;
const baseNotification = {
  eventType: "NEEDS_CHECK",
  refType: "INQUIRY",
  createdAt: new Date().toISOString(),
  readAt: null,
};
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.addInitScript(() =>
    sessionStorage.setItem(
      "ilro.owner.session",
      JSON.stringify({
        accessToken: "own_test",
        expiresAt: Date.now() + 600_000,
        name: "테스트",
        loginPhone: "01000000000",
        businessName: "테스트 업체",
        businessPhone: "",
      }),
    ),
  );
  await page.route("**/*", async (route) => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin === web) return route.continue();
    if (origin !== api) return route.abort();
    const headers = {
      "access-control-allow-origin": web,
      "access-control-allow-headers": "authorization,content-type",
      "access-control-allow-methods": "GET,POST,PUT,OPTIONS",
    };
    if (route.request().method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    let result;
    if (pathname.endsWith("/owner/me")) {
      result = {
        ownerId: 1,
        businessName: "테스트 업체",
        ownerName: null,
        phone: "01000000000",
        status: "ACTIVE",
        approvalStatus: "APPROVED",
        autoBookingEnabled: false,
        intakePaused: false,
      };
    } else if (pathname.endsWith("/owner/inquiries")) {
      result = { content: [], isLast: true };
    } else if (pathname.endsWith("/owner/home")) {
      result = { todayVisits: [] };
    } else if (pathname.endsWith("/read")) {
      const notificationId = Number(pathname.split("/").at(-2));
      assert.equal(route.request().method(), "POST");
      if (notificationId === 3 && failRead) {
        failRead = false;
        return route.fulfill({
          status: 503,
          headers,
          json: { success: false, message: "retry" },
        });
      }
      read.add(notificationId);
      result = {
        ...baseNotification,
        notificationId,
        refId: notificationId + 10,
        readAt: new Date().toISOString(),
      };
    } else if (pathname.endsWith("/owner/notifications")) {
      result = {
        content: [
          { ...baseNotification, notificationId: 1, refId: 11, safety: false },
          { ...baseNotification, notificationId: 2, refId: 12, safety: true },
          {
            ...baseNotification,
            notificationId: 3,
            refId: 13,
            refType: "RESERVATION",
            eventType: "RESERVATION_CONFIRMED",
            safety: true,
          },
        ].map((n) =>
          read.has(n.notificationId)
            ? { ...n, readAt: new Date().toISOString() }
            : n,
        ),
        page: 0,
        size: 100,
        totalElements: 3,
        totalPages: 1,
        isLast: true,
      };
    } else if (pathname.endsWith("/notification-settings")) {
      if (route.request().method() === "PUT") {
        assert.deepEqual(route.request().postDataJSON(), {
          ...prefs,
          NEEDS_CHECK: false,
        });
        await unblock;
        prefs.NEEDS_CHECK = false;
      }
      result = prefs;
    } else {
      throw new Error(`Unexpected API: ${pathname}`);
    }
    return route.fulfill({
      headers,
      json: { success: true, code: "OK", message: "", result },
    });
  });
  await page.goto(`${web}/owner/notifications/settings`);
  const safety = page.getByRole("checkbox", { name: /확인 필요/ });
  const change = page.getByRole("checkbox", { name: /예약 변경/ });
  await safety.uncheck();
  await Promise.all([
    page.waitForRequest(
      (r) =>
        r.method() === "PUT" &&
        r.url() === `${api}/api/v1/owner/notification-settings`,
    ),
    page.getByRole("button", { name: "설정 저장", exact: true }).click(),
  ]);
  assert.equal(await change.isDisabled(), true);
  finish();
  await page
    .getByText("알림 설정을 저장했어요. 다음 알림부터 적용돼요.")
    .waitFor();
  assert.equal(await change.isEnabled(), true);
  assert.equal(await change.isChecked(), true);
  assert.equal(await safety.isChecked(), false);
  await page.getByRole("link", { name: "알림으로 돌아가기" }).click();
  const tab = (name) => page.getByRole("tab", { name, exact: true });
  const panel = page.getByRole("tabpanel");
  const button = (name) => panel.getByRole("button", { name });
  const urgent = button(/안전 확인 요청.*문의 12번/);
  await urgent.waitFor();
  await button(/예약 13번/).waitFor();
  assert.equal(await button(/문의 11번/).count(), 1);
  assert.equal(await button(/문의 12번/).count(), 1);
  await page.getByRole("heading", { level: 2, name: "오늘" }).waitFor();
  await tab("안전 확인").click();
  await urgent.waitFor();
  assert.equal(await panel.getByRole("listitem").count(), 1);
  await tab("업무").click();
  await button(/예약 13번/).waitFor();
  assert.equal(await button(/문의 11번/).count(), 1);
  assert.equal(await urgent.count(), 0);
  await page.getByRole("checkbox", { name: /안 읽음 2/ }).check();
  await button("모두 읽음").click();
  await page.getByText(/일부 알림을 읽음으로 바꾸지 못했어요/).waitFor();
  assert.deepEqual([...read], [1]);
  assert.equal(await button(/문의 11번/).count(), 0);
  assert.equal(await button(/예약 13번/).count(), 1);
  await button("모두 읽음").click();
  await page.getByText("안 읽은 알림이 없어요.").waitFor();
  assert.deepEqual([...read], [1, 3]);
  await tab("전체").click();
  await urgent.waitFor();
  await page.reload();
  await urgent.waitFor();
  assert.equal(
    await page.getByRole("checkbox", { name: /안 읽음 1/ }).isChecked(),
    true,
  );
  await page.getByRole("link", { name: "홈으로 돌아가기" }).click();
  const bell = page.getByRole("link", { name: "알림, 안 읽음 1건" });
  await bell.waitFor();
  assert.equal(await bell.innerText(), "1");
  console.log(
    "PASS: notification settings, safety, tab-scoped read, partial failure and retry",
  );
} finally {
  finish();
  await browser.close();
}
