import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const web = "http://127.0.0.1:35232";
const api = "http://127.0.0.1:35231";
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
      "access-control-allow-methods": "GET,PUT,OPTIONS",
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
        ],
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
  const urgent = page.getByRole("region", { name: "안전 확인 요청" });
  const ordinary = page.getByRole("region", { name: "업무 알림" });
  await urgent.getByRole("button", { name: /문의 12번/ }).waitFor();
  await ordinary.getByRole("button", { name: /예약 13번/ }).waitFor();
  assert.equal(await urgent.getByRole("button").count(), 1);
  assert.equal(
    await ordinary.getByRole("button", { name: /문의 11번/ }).count(),
    1,
  );
  assert.deepEqual(
    await page.getByRole("heading", { level: 2 }).allTextContents(),
    ["안전 확인 요청", "업무 알림"],
  );
  console.log(
    "PASS: pending save locks edits; in-app safety alerts stay separate and first when external alerts are off",
  );
} finally {
  finish();
  await browser.close();
}
