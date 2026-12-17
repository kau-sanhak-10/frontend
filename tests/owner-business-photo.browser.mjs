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
// 다른 사장님 설정 조회가 실패해도 사진은 독립적으로 저장·조회해야 한다.
let jpeg = null;
let fail = false;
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
    } else if (pathname === "/api/v1/owner/business/photo") {
      assert.equal(route.request().headers().authorization, "Bearer own_test");
      if (route.request().method() === "PUT") {
        assert.equal(route.request().headers()["content-type"], "image/jpeg");
        if (fail)
          return route.fulfill({
            status: 500,
            headers,
            json: { success: false, code: "ERROR", message: "", result: null },
          });
        jpeg = route.request().postDataBuffer().toString("base64");
        assert.match(jpeg, /^\/9j\//);
      }
      result = jpeg;
    } else return route.fulfill({ status: 503, headers });
    return route.fulfill({
      headers,
      json: { success: true, code: "OK", message: "", result },
    });
  });
  await page.goto(web + "/owner/business");
  const pick = async () => {
    await page.getByRole("button", { name: "업체 사진 변경" }).click();
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "사진 선택" }).click();
    await (await chooser).setFiles("public/owner/examples/boiler-example.png");
  };
  const apply = page.getByRole("button", { name: "사진 적용" });
  await pick();
  await page.getByRole("dialog").getByAltText("업체 프로필").waitFor();
  await page.getByRole("button", { name: "취소" }).click();
  assert.equal(jpeg, null);
  await pick();
  await apply.click();
  await page
    .getByRole("status")
    .filter({ hasText: "업체 사진을 변경했어요." })
    .waitFor();
  const photo = page.getByRole("img", { name: "업체 프로필" });
  await page.reload();
  assert.equal(
    await photo.getAttribute("src"),
    "data:image/jpeg;base64," + jpeg,
  );
  await photo.evaluate((im) => im.decode());
  assert.equal(await photo.evaluate((im) => im.naturalWidth), 384);
  fail = true;
  await pick();
  await apply.click();
  await page
    .getByRole("dialog")
    .getByText(/사진을 저장하지 못했어요/)
    .waitFor();
  await page.getByRole("button", { name: "취소" }).click();
  assert.equal(
    await photo.getAttribute("src"),
    "data:image/jpeg;base64," + jpeg,
  );
} finally {
  await browser.close();
}
