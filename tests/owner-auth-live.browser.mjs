import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { mkdir } from "node:fs/promises";

const base = process.env.OWNER_QA_BASE_URL || "http://127.0.0.1:35115";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(base).hostname));
const api = base.endsWith(":35232")
  ? "http://127.0.0.1:35231"
  : "http://127.0.0.1:35116";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE_PATH
    ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href
    : "playwright"
);
const browser = await chromium.launch({
  headless: true,
  channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
});
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const owner = {
    ownerId: 42,
    businessName: "테스트 보일러",
    approvalStatus: "APPROVED",
    status: "ACTIVE",
  };
  const expiresAt = new Date(Date.now() + 600_000).toISOString();
  const createdAt = new Date().toISOString();
  const address = "한국항공대학교";
  const symptom = "시연 테스트 — 경동나비엔 보일러인데 온수가 안 나와요";
  const inquiry = {
    inquiryId: 12,
    status: "COLLECTING",
    handlerMode: "AI",
    safetyFlag: false,
    ownerCheckReason: null,
    createdAt,
  };
  let ownerName = "테스트";
  let logoutAttempts = 0;
  let withdrawalAttempts = 0;
  let verificationSends = 0;
  let businessWrites = 0;
  let business = {
    businessName: owner.businessName,
    contactPhone: null,
    address: null,
    lat: null,
    lng: null,
    customerNotice: null,
    serviceDescription: null,
  };
  let intakePaused = false;
  let intakeWrites = 0;
  let reconcileFailures = 0;
  let autoBookingEnabled = true;
  let expectedBusinessName = "새 업체명";
  let nextLocation = {};
  let areas = [];
  await context.route("**/*", async (route) => {
    const request = route.request();
    const { origin, pathname } = new URL(request.url());
    if (origin === base) return route.continue();
    if (origin !== api) return route.abort();
    const headers = {
      "access-control-allow-origin": base,
      "access-control-allow-methods": "GET, POST, PUT, PATCH, OPTIONS",
      "access-control-allow-headers": "authorization, content-type",
    };
    if (request.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    const reply = (result, status = 200, code = "OK") =>
      route.fulfill({
        headers,
        status,
        json: { success: status < 400, code, message: "", result },
      });
    switch (`${request.method()} ${pathname}`) {
      case "POST /api/v1/auth/verifications":
        assert.deepEqual(request.postDataJSON(), {
          purpose: "OWNER_LOGIN",
          phone: "01000000000",
        });
        if (++verificationSends === 2)
          return reply(
            { retryAfterSeconds: 54 },
            429,
            "VERIFICATION_RESEND_TOO_SOON",
          );
        return reply(
          {
            verificationId: 101,
            expiresAt,
            resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
          },
          201,
        );
      case "POST /api/v1/auth/verifications/101/confirm":
        if (request.postDataJSON().code === "111111")
          return reply({ attemptsLeft: 4 }, 400, "VERIFICATION_CODE_MISMATCH");
        assert.deepEqual(request.postDataJSON(), { code: "123456" });
        return reply({
          purpose: "OWNER_LOGIN",
          accessToken: "own_test",
          expiresAt,
          owner,
        });
      case "GET /api/v1/owner/business/photo":
        return reply(null);
      case "PATCH /api/v1/owner/me":
        assert.deepEqual(request.postDataJSON(), { ownerName: "새 이름" });
        ownerName = request.postDataJSON().ownerName;
        return reply({
          ...owner,
          ownerName,
          phone: "01000000000",
          autoBookingEnabled,
          intakePaused,
        });
      case "GET /api/v1/owner/me":
        assert.equal(request.headers().authorization, "Bearer own_test");
        if (reconcileFailures-- > 0) return reply(null, 503, "UNAVAILABLE");
        return reply({
          ...owner,
          ownerName,
          phone: "01000000000",
          autoBookingEnabled,
          intakePaused,
        });
      case "POST /api/v1/owner/withdrawal-requests":
        assert.equal(request.headers().authorization, "Bearer own_test");
        assert.deepEqual(request.postDataJSON(), { verificationId: 101 });
        if (++withdrawalAttempts === 1)
          return reply(
            { openInquiries: 1, activeReservations: 2 },
            422,
            "WITHDRAWAL_BLOCKED",
          );
        return reply({
          ownerId: 42,
          status: "WITHDRAWN",
          withdrawnAt: createdAt,
        });
      case "GET /api/v1/owner/business":
        assert.equal(request.headers().authorization, "Bearer own_test");
        return reply(business);
      case "GET /api/v1/owner/booking-settings":
        assert.equal(request.headers().authorization, "Bearer own_test");
        return reply({
          businessHours: Array.from({ length: 7 }, (_, i) => ({
            dayOfWeek: i + 1,
            isClosed: true,
            openTime: null,
            closeTime: null,
          })),
          lunchStart: null,
          lunchEnd: null,
          maxDailyVisits: null,
          bufferMinutes: 0,
          travelMode: "CAR",
          autoBookingEnabled,
        });
      case "GET /api/v1/owner/work-types":
        assert.equal(request.headers().authorization, "Bearer own_test");
        return reply({ workTypes: [] });
      case "GET /api/v1/owner/service-areas":
        assert.equal(request.headers().authorization, "Bearer own_test");
        return reply({ serviceAreas: areas });
      case "GET /api/v1/owner/addresses":
        assert.equal(request.headers().authorization, "Bearer own_test");
        assert.equal(
          new URL(request.url()).searchParams.get("query"),
          "덕양로 1",
        );
        return reply({
          addresses: [{ address: "테스트 출발지", lat: 37.5, lng: 127 }],
        });
      case "GET /api/v1/owner/regions":
        assert.equal(request.headers().authorization, "Bearer own_test");
        return reply({
          regions: [{ regionCode: "41281", regionName: "고양시 덕양구" }],
        });
      case "PUT /api/v1/owner/service-areas":
        assert.equal(request.headers().authorization, "Bearer own_test");
        areas = request.postDataJSON().serviceAreas;
        return reply({ serviceAreas: areas });
      case "PUT /api/v1/owner/business":
        assert.equal(request.headers().authorization, "Bearer own_test");
        assert.deepEqual(request.postDataJSON(), {
          ...business,
          businessName: expectedBusinessName,
          ...nextLocation,
        });
        if (++businessWrites === 1) return reply(null, 503, "UNAVAILABLE");
        business = request.postDataJSON();
        return reply(business);
      case "PATCH /api/v1/owner/intake":
        assert.equal(request.headers().authorization, "Bearer own_test");
        assert.equal(typeof request.postDataJSON().intakePaused, "boolean");
        intakePaused = request.postDataJSON().intakePaused;
        if (++intakeWrites === 1) {
          business = { ...business, contactPhone: "0212345678" };
          autoBookingEnabled = false;
          reconcileFailures = 1;
          return route.abort("failed");
        }
        return reply({ intakePaused });
      case "GET /api/v1/owner/notifications":
        assert.equal(request.headers().authorization, "Bearer own_test");
        return reply({ content: [], isLast: true });
      case "GET /api/v1/owner/inquiries":
        assert.equal(request.headers().authorization, "Bearer own_test");
        return reply({
          content: [{ ...inquiry, symptom, lastMessage: { preview: symptom } }],
          isLast: true,
        });
      case "GET /api/v1/owner/home":
        assert.equal(request.headers().authorization, "Bearer own_test");
        return reply({ todayVisits: [] });
      case "GET /api/v1/owner/inquiries/12":
        assert.equal(request.headers().authorization, "Bearer own_test");
        return reply({
          ...inquiry,
          version: 1,
          visitInfo: { address, name: null, workCategory: null },
          fields: [
            {
              fieldKey: "manufacturer",
              required: false,
              value: "귀뚜라미",
              source: "PHOTO",
              status: "UNCONFIRMED",
              unconfirmedReason: "CONFLICT",
              photoId: 7,
              messageId: null,
              updatedAt: createdAt,
              history: [],
            },
          ],
          aiSummary: {
            summary: null,
            decidedAt: createdAt,
            conflicts: [
              {
                fieldKey: "manufacturer",
                candidates: [
                  {
                    value: "경동나비엔",
                    source: "CUSTOMER",
                    evidence: { messageId: 1 },
                  },
                  {
                    value: "귀뚜라미",
                    source: "PHOTO",
                    evidence: { photoId: 7 },
                  },
                ],
              },
            ],
          },
          photos: [{ photoId: 7, messageId: null }],
          reservation: null,
        });
      case "GET /api/v1/owner/inquiries/12/messages":
        assert.equal(request.headers().authorization, "Bearer own_test");
        return reply({
          messages: [
            {
              messageId: 1,
              sender: "CUSTOMER",
              content: symptom,
              photoIds: [],
              createdAt,
            },
          ],
          hasMore: false,
        });
      case "GET /api/v1/owner/inquiries/12/photos/7/url":
        assert.equal(request.headers().authorization, "Bearer own_test");
        return reply({
          photoId: 7,
          url: `${base}/owner/examples/boiler-example.png`,
          expiresAt,
        });
      case "POST /api/v1/auth/logout":
        assert.equal(request.headers().authorization, "Bearer own_test");
        return ++logoutAttempts === 1
          ? reply(null, 503, "UNAVAILABLE")
          : reply(null);
      default:
        throw new Error(
          `Unexpected API request: ${request.method()} ${pathname}`,
        );
    }
  });

  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${base}/owner/login`);
  await page
    .getByRole("heading", { name: "사장님 로그인", exact: true })
    .waitFor();
  assert.equal(await page.locator('img[src*="ilro-wordmark"]').count(), 1);
  assert.equal(await page.getByRole("main").getByRole("button").count(), 1);
  assert.equal(await page.getByLabel("문자 인증번호").count(), 0);
  await page.getByLabel("휴대전화번호", { exact: true }).fill("01000000000");
  await page.getByRole("button", { name: "인증번호 받기" }).click();
  const code = page.getByLabel("문자 인증번호", { exact: true });
  const login = page.getByRole("button", { name: "로그인", exact: true });
  await code.waitFor();
  assert.equal(
    await page.getByRole("button", { name: /다시 받기/ }).isDisabled(),
    true,
  );
  assert.equal(await login.isDisabled(), true);
  await code.fill("111111");
  await login.click();
  await page.getByText(/남은 시도 4회/).waitFor();
  await code.fill("123456");
  await login.click();
  await page.getByRole("heading", { name: owner.businessName }).waitFor();
  assert.equal(await page.getByRole("note").count(), 0);
  await page.getByRole("link", { name: "접수", exact: true }).click();
  await page.getByRole("link", { name: /시연 테스트/ }).click();
  await page.getByRole("heading", { name: /접수 #\d+/ }).waitFor();
  await page.getByText(address, { exact: true }).waitFor();
  await page
    .getByText(`“${symptom}”`, { exact: true })
    .filter({ visible: true })
    .waitFor();
  await page.getByRole("button", { name: /제조사.*확인 필요/ }).click();
  await page.getByText("서로 다른 값이 있어 확인이 필요해요.").waitFor();
  await page.getByText("서로 다른 값 보기", { exact: true }).click();
  await page.getByText("고객 설명: 경동나비엔", { exact: true }).waitFor();
  await page.getByText("사진: 귀뚜라미", { exact: true }).waitFor();
  await page.getByText(`고객 메시지: “${symptom}”`, { exact: true }).waitFor();
  const evidence = page
    .locator("details")
    .filter({ hasText: "서로 다른 값 보기" });
  await evidence
    .getByRole("link", { name: "고객 사진 1 원본 보기 (새 탭)" })
    .waitFor();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  await page.goto(`${base}/owner`);
  await page.reload();
  await page.getByRole("link", { name: "업체", exact: true }).click();
  const installLink = page.getByRole("link", { name: "홈 화면에 추가" });
  await installLink.waitFor();
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  const lastRow = await installLink.boundingBox();
  const tabs = await page
    .getByRole("navigation", { name: "사장님 메뉴" })
    .boundingBox();
  assert.ok(
    lastRow && tabs && lastRow.y + lastRow.height <= tabs.y,
    "하단 탭이 기본 설정의 마지막 항목을 가리지 않아야 합니다.",
  );
  await page.getByRole("link", { name: "내 계정" }).click();
  await page.getByText("010-••••-0000").waitFor();
  const name = page.getByLabel("이름", { exact: true });
  await name.fill("새 이름");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await page.getByText("이름을 저장했어요.").waitFor();
  await page.reload();
  assert.equal(await name.inputValue(), "새 이름");
  const manifestResponse = await page.request.get(
    `${base}/manifest.webmanifest`,
  );
  assert.ok(manifestResponse.ok());
  const manifest = await manifestResponse.json();
  assert.equal(manifest.start_url, "/owner");
  assert.equal(manifest.display, "standalone");
  const installGuide = page
    .getByRole("link", { name: "홈 화면에 추가" })
    .locator("..");
  await page.getByRole("link", { name: "홈 화면에 추가" }).press("Enter");
  await page.getByText(/Chrome에서 일로/).waitFor();
  await page.getByRole("button", { name: "아이폰" }).click();
  await page.getByText(/Safari에서 일로/).waitFor();
  await page.getByText(/알림 권한은 앱 설치와 별개/).waitFor();
  const originalViewport = page.viewportSize();
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
  }
  if (originalViewport) await page.setViewportSize(originalViewport);
  await page.getByRole("link", { name: "뒤로 가기" }).click();
  await installGuide.waitFor();
  // Chromium does not emulate installed display-mode; exercise the shipped rule.
  assert.equal(
    await installGuide.evaluate((guide) => {
      const rule = Array.from(document.styleSheets)
        .flatMap((sheet) => Array.from(sheet.cssRules))
        .find(
          (rule) =>
            rule instanceof CSSMediaRule &&
            rule.conditionText.replace(/\s/g, "") ===
              "(display-mode:standalone)" &&
            Array.from(rule.cssRules).some(
              (child) =>
                child instanceof CSSStyleRule &&
                guide.matches(child.selectorText) &&
                child.style.display === "none",
            ),
        );
      if (!rule) return false;
      rule.media.mediaText = "all";
      return true;
    }),
    true,
  );
  assert.equal(await installGuide.isVisible(), false);
  await page.getByRole("link", { name: "업체 운영" }).click();
  await page.getByRole("link", { name: "업체 정보" }).waitFor();
  await page.goto(base + "/owner/settings");
  await page.getByRole("button", { name: /업체정보/ }).click();
  const businessName = page.getByLabel("업체 이름", { exact: true });
  const saveSettings = page.getByRole("button", { name: "변경사항 저장" });
  await businessName.fill("새 업체명");
  await saveSettings.click();
  await page
    .getByRole("alert")
    .filter({ hasText: "입력은 남겨 뒀어요" })
    .waitFor();
  assert.equal(await businessName.inputValue(), "새 업체명");
  await saveSettings.click();
  await page.getByText("이 항목을 저장했어요.", { exact: true }).waitFor();
  assert.equal(businessWrites, 2);
  await mkdir(".impeccable/review", { recursive: true });
  await page.screenshot({
    path: ".impeccable/review/settings-edit.png",
    fullPage: true,
  });
  await page.reload();
  await page.getByRole("heading", { name: "새 업체명" }).waitFor();
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    await page.screenshot({
      path: `.impeccable/review/settings-${width}.png`,
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: /업체정보/ }).click();
  expectedBusinessName = "작성 중인 업체명";
  await businessName.fill(expectedBusinessName);
  await page.getByRole("button", { name: "설정 목록으로" }).click();
  await page.getByRole("button", { name: /접수·예약/ }).click();
  await page.getByRole("checkbox", { name: "새 문의 받기" }).uncheck();
  assert.equal(
    await page.getByRole("checkbox", { name: "자동 예약 켜기" }).isDisabled(),
    true,
  );
  await saveSettings.click();
  await page.getByText(/서버 상태를 아직 확인하지 못했어요/).waitFor();
  await page.screenshot({
    path: ".impeccable/review/settings-unknown-save.png",
    fullPage: true,
  });
  assert.equal(intakePaused, true);
  assert.equal(
    await page.getByRole("checkbox", { name: "새 문의 받기" }).isDisabled(),
    true,
  );
  await page
    .getByRole("button", { name: "서버 상태 다시 확인", exact: true })
    .click();
  await page.getByText(/서버의 현재 상태를 확인했어요/).waitFor();
  const pause = page.getByRole("checkbox", { name: "새 문의 받기" });
  const auto = page.getByRole("checkbox", { name: "자동 예약 켜기" });
  assert.equal(await auto.isChecked(), false);
  assert.equal(await auto.isDisabled(), false);
  assert.equal(await pause.isChecked(), false);
  assert.equal(await pause.isDisabled(), false);
  await pause.check();
  assert.equal(await saveSettings.isEnabled(), true);
  await saveSettings.click();
  await page.getByText("이 항목을 저장했어요.", { exact: true }).waitFor();
  assert.equal(intakePaused, false);
  await pause.uncheck();
  await saveSettings.click();
  await page.getByText("이 항목을 저장했어요.", { exact: true }).waitFor();
  assert.equal(intakePaused, true);
  assert.equal(intakeWrites, 3);
  await page.getByRole("button", { name: "설정 목록으로" }).click();
  await page.getByRole("button", { name: /업체정보/ }).click();
  assert.equal(await businessName.inputValue(), expectedBusinessName);
  assert.equal(
    await page.getByLabel("대표 연락처 (선택)", { exact: true }).inputValue(),
    "0212345678",
  );
  await page.screenshot({
    path: ".impeccable/review/settings-rebased-draft.png",
    fullPage: true,
  });
  await saveSettings.click();
  await page.getByText("이 항목을 저장했어요.", { exact: true }).waitFor();
  assert.equal(business.contactPhone, "0212345678");
  assert.equal(business.businessName, expectedBusinessName);
  assert.equal(businessWrites, 3);
  await page.getByRole("button", { name: "출장 출발지" }).click();
  await page.getByLabel("새 출발지 검색어").fill("덕양로 1");
  await page.getByRole("button", { name: "출발지 검색", exact: true }).click();
  await page.getByRole("button", { name: "테스트 출발지 선택" }).click();
  nextLocation = { address: "테스트 출발지", lat: 37.5, lng: 127 };
  await saveSettings.click();
  await page.getByText("이 항목을 저장했어요.", { exact: true }).waitFor();
  assert.equal(business.address, "테스트 출발지");
  await page.getByRole("button", { name: "설정 목록으로" }).click();
  await page.getByRole("button", { name: /방문지역.*지역/ }).click();
  await page.getByLabel("방문지역 검색어").fill("고양시");
  await page
    .getByRole("button", { name: "방문지역 검색", exact: true })
    .click();
  await page.getByRole("button", { name: "고양시 덕양구 선택" }).click();
  await page.getByRole("button", { name: "고양시 덕양구 삭제" }).waitFor();
  await saveSettings.click();
  await page
    .getByRole("status")
    .filter({ hasText: "이 항목을 저장했어요." })
    .waitFor();
  assert.deepEqual(areas, [
    { regionCode: "41281", regionName: "고양시 덕양구" },
  ]);
  await page.reload();
  await page.getByRole("button", { name: /방문지역.*1개/ }).click();
  await page.getByRole("button", { name: "고양시 덕양구 삭제" }).waitFor();
  await page.getByRole("button", { name: "설정 목록으로" }).click();
  await page.getByRole("link", { name: "내 계정으로" }).click();
  const logout = page.getByRole("button", { name: "로그아웃" });
  await logout.click();
  await page.getByText(/로그아웃하지 못했어요/).waitFor();
  await logout.click();
  await page.getByText("로그아웃했어요.").waitFor();
  assert.equal(
    await page.evaluate(() => sessionStorage.getItem("ilro.owner.session")),
    null,
  );
  await page.evaluate(
    (session) => {
      sessionStorage.setItem("ilro.owner.session", JSON.stringify(session));
    },
    {
      accessToken: "own_test",
      expiresAt: Date.now() + 600_000,
      name: "테스트",
      loginPhone: "01000000000",
      businessName: owner.businessName,
      businessPhone: "01000000000",
    },
  );
  await page.goto(`${base}/owner/account`);
  await page.getByRole("button", { name: "회원 탈퇴 안내" }).click();
  const withdrawPanel = page.getByRole("region", { name: "회원 탈퇴" });
  await withdrawPanel.getByRole("button", { name: "인증번호 받기" }).click();
  await withdrawPanel
    .getByRole("alert")
    .filter({ hasText: "1분 후에 다시 받아 주세요." })
    .waitFor();
  await withdrawPanel.getByRole("button", { name: "인증번호 받기" }).click();
  await withdrawPanel.getByLabel("문자 인증번호").fill("123456");
  await withdrawPanel.getByRole("button", { name: "인증번호 확인" }).click();
  const confirmWithdrawal = withdrawPanel.getByRole("button", {
    name: "회원 탈퇴 확정",
  });
  await confirmWithdrawal.waitFor();
  assert.equal(withdrawalAttempts, 0);
  await confirmWithdrawal.click();
  await withdrawPanel
    .getByRole("alert")
    .filter({ hasText: "미처리 문의 1건, 진행 중 방문 2건" })
    .waitFor();
  assert.notEqual(
    await page.evaluate(() => sessionStorage.getItem("ilro.owner.session")),
    null,
  );
  await confirmWithdrawal.click();
  await page.waitForURL("**/owner/login?reason=withdrawn");
  await page.getByText("회원 탈퇴가 처리됐어요.").waitFor();
  assert.equal(
    await page.evaluate(() => sessionStorage.getItem("ilro.owner.session")),
    null,
  );
  await page.evaluate(() => {
    sessionStorage.setItem(
      "ilro.owner.session",
      JSON.stringify({
        accessToken: "own_expired_test",
        expiresAt: Date.now() - 1000,
        name: "테스트",
        loginPhone: "01000000000",
        businessName: "테스트",
        businessPhone: "01000000000",
      }),
    );
  });
  await page.goto(new URL(manifest.start_url, base).href);
  await page.waitForURL("**/owner/login?reason=expired");
  await page.getByRole("button", { name: "인증번호 받기" }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS: owner verification/details, PWA guide, conflict-safe settings, logout, withdrawal reauthentication, open-work block and confirmed withdrawal",
  );
} finally {
  await browser.close();
}
