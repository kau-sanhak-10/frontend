import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

// API 주소를 35372로 빌드한 뒤 프론트를 35373에 띄워 실행합니다. 외부 요청은 보내지 않습니다.
const base = "http://127.0.0.1:35373";
const api = "http://127.0.0.1:35372";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE_PATH
    ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href
    : "playwright"
);
const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
});
const finishConfirmation = Promise.withResolvers();
const finishLogout = Promise.withResolvers();
const key = "ilro.admin.session";
const expiration = new Date(Date.now() + 60_000).toISOString();
const registrationAttempts = [];

try {
  const page = await browser.newPage();
  await page.addInitScript(
    ({ key, expiration }) => {
      if (location.pathname !== "/admin/owners/new") return;
      sessionStorage.setItem(
        key,
        JSON.stringify({
          mode: "live",
          token: "adm_test",
          name: "운영 테스트",
          role: "STAFF",
          phone: "01000000000",
          expiresAt: Date.parse(expiration),
        }),
      );
    },
    { key, expiration },
  );
  await page.route("**/*", async (route) => {
    const request = route.request();
    const { origin, pathname } = new URL(request.url());
    if (origin === base) return route.continue();
    if (origin !== api) return route.abort();
    const headers = {
      "access-control-allow-origin": base,
      "access-control-allow-headers": "authorization, content-type",
      "access-control-allow-methods": "POST, OPTIONS",
    };
    if (request.method() === "OPTIONS")
      return route.fulfill({ headers, status: 204 });
    const reply = (result, status = 200, code = "OK") =>
      route.fulfill({
        headers,
        status,
        json: { success: status < 400, code, message: "", result },
      });
    if (pathname === "/api/v1/auth/verifications") {
      return reply({
        verificationId: request.postDataJSON().phone === "01000000001" ? 1 : 2,
        expiresAt: expiration,
        resendAvailableAt: expiration,
      });
    }
    if (pathname.endsWith("/confirm")) {
      if (pathname.endsWith("/1/confirm")) {
        await finishConfirmation.promise;
      }
      return reply({ purpose: "OWNER_SIGNUP", verifiedAt: expiration });
    }
    if (pathname === "/api/v1/admin/owners") {
      registrationAttempts.push(request.postDataJSON());
      return reply(null, 404, "VERIFICATION_NOT_FOUND");
    }
    if (pathname === "/api/v1/auth/logout") {
      assert.equal(request.headers().authorization, "Bearer adm_test");
      await finishLogout.promise;
      return reply(null).catch(() => {});
    }
    return route.abort();
  });

  await page.goto(`${base}/admin/owners/new`);
  const phone = page.getByLabel("휴대전화번호 (필수)");
  const send = page.getByRole("button", { name: "이 번호로 확인 문자 보내기" });
  const confirm = page.getByRole("button", { name: "확인", exact: true });
  const register = page.getByRole("button", { name: "승인 대기로 등록" });
  const enterCode = async () => {
    await send.click();
    await page.getByLabel("사장님이 받은 인증번호 6자리").fill("123456");
    await confirm.click();
  };
  await page.getByLabel("업체명 (필수)").fill("테스트 업체");
  await phone.fill("01000000001");
  const oldConfirmation = page.waitForRequest(
    (r) => r.method() === "POST" && r.url().endsWith("/1/confirm"),
  );
  await enterCode();
  await oldConfirmation;
  await phone.fill("01000000002");
  await send.waitFor();
  const oldResponse = page.waitForResponse((r) =>
    r.url().endsWith("/1/confirm"),
  );
  finishConfirmation.resolve();
  await (await oldResponse).finished();
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(resolve)),
  );
  await register.click();
  await page
    .getByText("사장님 로그인 번호의 문자 확인을 먼저 해 주세요.")
    .waitFor({ timeout: 2_000 });
  assert.equal(registrationAttempts.length, 0);

  await enterCode();
  await page.getByText(/번호 문자 확인 완료/).waitFor();
  await register.click();
  await send.waitFor();
  assert.equal(registrationAttempts[0].phone, "01000000002");
  assert.equal(registrationAttempts[0].phoneVerificationId, 2);

  const logout = page.waitForRequest(
    (r) => r.method() === "POST" && r.url().endsWith("/auth/logout"),
  );
  await page.getByRole("button", { name: "로그아웃" }).click();
  await logout;
  await page.waitForURL(`${base}/admin/login?reason=logout`, {
    timeout: 2_000,
  });
  assert.equal(
    await page.evaluate((key) => sessionStorage.getItem(key), key),
    null,
  );
  console.log(
    "통과: 이전 번호 인증 무시, 같은 번호 재인증 복구, 서버 응답 전 브라우저 로그아웃",
  );
} finally {
  finishConfirmation.resolve();
  finishLogout.resolve();
  await browser.close();
}
