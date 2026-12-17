import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const base = process.env.OWNER_QA_BASE_URL || "http://127.0.0.1:35115";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(base).hostname));
const api = "http://127.0.0.1:35116";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE_PATH
    ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href
    : "playwright"
);
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH,
});

try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    timezoneId: "America/Los_Angeles",
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const now = new Date("2026-11-26T00:00:00Z");
  const expiresAt = "2026-11-30T00:00:00Z";
  const owner = {
    ownerId: 42,
    businessName: "테스트 보일러",
    approvalStatus: "APPROVED",
    status: "ACTIVE",
  };
  let visit;
  let otherVisit;
  let earlierVisits = [];
  const visits = () => [visit, otherVisit, ...earlierVisits].filter(Boolean);
  const inquiry = {
    inquiryId: 14,
    status: "OWNER_CHECK",
    ownerCheckReason: "CUSTOMER_REQUEST",
    handlerMode: "OWNER",
    safetyFlag: false,
    symptom: "온수 문의",
    createdAt: now.toISOString(),
  };
  let otherChange;
  let block;
  let version = 1;
  let proposal;
  let changeStatus = "REQUESTED";
  let proposedStartAt = null;
  let dropsManualResponse = true;
  let manualKey;
  let reloaded = 0;
  let fallbackDenied = false;
  await page.clock.setFixedTime(now);
  await page.addInitScript(() => {
    if (!location.pathname.startsWith("/owner/schedule")) return;
    sessionStorage.setItem(
      "ilro.owner.session",
      JSON.stringify({
        accessToken: "own_test",
        expiresAt: Date.parse("2026-11-30T00:00:00Z"),
        name: "사장님",
        loginPhone: "01000000000",
        businessName: "테스트 보일러",
        businessPhone: "01000000000",
      }),
    );
  });
  await context.route("**/*", async (route) => {
    const request = route.request();
    const { origin, pathname, searchParams } = new URL(request.url());
    if (origin === base) return route.continue();
    if (origin !== api) return route.abort();
    const headers = {
      "access-control-allow-origin": base,
      "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
      "access-control-allow-headers":
        "authorization, content-type, idempotency-key",
    };
    if (request.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    const reply = (result, status = 200, code = "OK") =>
      route.fulfill({
        headers,
        status,
        json: { success: status < 400, code, message: "", result },
      });
    assert.equal(request.headers().authorization, "Bearer own_test");
    switch (`${request.method()} ${pathname}`) {
      case "GET /api/v1/owner/me":
        return reply({
          ...owner,
          ownerName: "사장님",
          phone: "01000000000",
          contactPhone: null,
          expiresAt,
        });
      case "GET /api/v1/owner/schedule": {
        reloaded++;
        assert.equal(searchParams.get("from"), "2026-11-23");
        assert.equal(searchParams.get("to"), "2026-11-29");
        if (fallbackDenied) return reply(null, 401, "UNAUTHORIZED");
        return reply({
          from: searchParams.get("from"),
          to: searchParams.get("to"),
          days: [
            {
              date: "2026-11-26",
              blocks: block ? [block] : [],
              visits: visits(),
            },
          ],
        });
      }
      case "GET /api/v1/owner/work-types":
        return reply({
          workTypes: [
            {
              workTypeId: 56,
              workCategory: "REPAIR",
              isActive: true,
              durationMinutes: 60,
              autoBookingAllowed: false,
            },
          ],
        });
      case "GET /api/v1/owner/addresses":
        return reply({
          addresses: [{ address: "서울시 가상로 1", lat: 37.5, lng: 126.8 }],
        });
      case "POST /api/v1/owner/reservations": {
        const body = request.postDataJSON();
        if (!body.acknowledgeOutsideHours)
          return reply(
            { reason: "OUTSIDE_BUSINESS_HOURS" },
            409,
            "SLOT_UNAVAILABLE",
          );
        assert.equal(body.workTypeId, 56);
        assert.equal(body.customerPhone, "01000000000");
        assert.equal(body.startAt, "2026-11-26T14:00:00+09:00");
        assert.deepEqual([body.lat, body.lng], [37.5, 126.8]);
        const key = request.headers()["idempotency-key"];
        assert.match(key, /^[0-9a-f-]{36}$/);
        if (dropsManualResponse) {
          dropsManualResponse = false;
          manualKey = key;
          visit = {
            reservationId: 11,
            inquiryId: null,
            status: "CONFIRMED",
            startAt: body.startAt,
            endAt: "2026-11-26T15:00:00+09:00",
            customerName: "가상 예약",
            workCategory: "REPAIR",
            address: body.address,
            isManual: true,
            activeChange: null,
            travelMinutes: 18,
            travelDistanceMeters: 2400,
            travelStatus: "OK",
          };
          return route.abort();
        }
        assert.equal(key, manualKey);
        return reply({ reservationId: 11 });
      }
      case "GET /api/v1/owner/change-requests":
        if (searchParams.get("status") === "REQUESTED")
          return reply({
            changes:
              changeStatus === "REQUESTED"
                ? [
                    {
                      changeId: 92,
                      reservationId: 12,
                      status: "REQUESTED",
                      requestNote: "오후 방문 희망",
                    },
                  ]
                : [],
          });
        assert.ok(searchParams.get("status").includes("APPLIED"));
        return reply({
          changes: [
            ...(otherChange ? [otherChange] : []),
            {
              changeId: 91,
              reservationId: 11,
              status: changeStatus,
              customerName: "가상 예약",
              requestNote: "16시 이후 부탁드립니다.",
              prevStartAt: "2026-11-26T14:00:00+09:00",
              prevEndAt: "2026-11-26T15:00:00+09:00",
              prevAddress: "서울시 가상로 1",
              proposedStartAt,
              proposedAddress: null,
              addressChangeApplied: false,
              expiresAt:
                changeStatus === "REQUESTED"
                  ? null
                  : "2026-11-27T15:00:00+09:00",
            },
          ],
        });
      case "GET /api/v1/owner/home":
        return reply({ todayVisits: visits() });
      case "GET /api/v1/owner/notifications":
        return reply({ content: [], isLast: true });
      case "GET /api/v1/owner/inquiries":
        return reply({ content: [inquiry], isLast: true });
      case "GET /api/v1/owner/inquiries/14":
        return reply({
          ...inquiry,
          status: otherVisit ? "BOOKED" : inquiry.status,
          ownerCheckReason: otherVisit ? null : inquiry.ownerCheckReason,
          version: 1,
          photos: [],
          fields: [],
          reservation: otherVisit,
        });
      case "GET /api/v1/owner/inquiries/14/messages":
        return reply({
          messages: [
            {
              messageId: 2,
              sender: "CUSTOMER",
              content: "온수가 안 나와요",
              photoIds: [],
              createdAt: now.toISOString(),
            },
          ],
          hasMore: false,
        });
      case "GET /api/v1/owner/reservations/11/work-note":
      case "GET /api/v1/owner/reservations/12/work-note":
        return reply({
          reservationId: Number(pathname.split("/").at(-2)),
          content: "도착 전 연락",
          updatedAt: now.toISOString(),
        });
      case "GET /api/v1/owner/reservations/12":
        return reply(otherVisit);
      case "POST /api/v1/owner/reservations/12/proposals":
        otherChange = {
          changeId: 92,
          reservationId: 12,
          status: "PROPOSED",
          proposedStartAt: request.postDataJSON().proposedStartAt,
          addressChangeApplied: false,
        };
        otherVisit.activeChange = otherChange;
        return reply(otherChange);
      case "GET /api/v1/owner/reservations/11":
        return reply({ ...visit, version, activeChange: proposal ?? null });
      case "POST /api/v1/owner/reservations/11/proposals": {
        const body = request.postDataJSON();
        assert.equal(body.baseVersion, version);
        assert.equal(body.changeId, proposal?.changeId ?? null);
        assert.equal(
          body.proposedStartAt,
          proposal ? "2026-11-26T16:00:00+09:00" : "2026-11-27T14:00:00+09:00",
        );
        proposedStartAt = body.proposedStartAt;
        proposal = { changeId: 91, status: "PROPOSED", proposed: null };
        changeStatus = "PROPOSED";
        visit.activeChange = proposal;
        version++;
        return reply(proposal);
      }
      case "POST /api/v1/owner/reservations/11/cancel":
        assert.deepEqual(request.postDataJSON(), {
          version,
          reason: "검증용 취소",
        });
        visit = undefined;
        return reply({ status: "CANCELED" });
      case "POST /api/v1/owner/blocks": {
        const body = request.postDataJSON();
        if (!body.acknowledgeConflicts)
          return reply([], 409, "BLOCK_CONFLICTS_RESERVATION");
        block = {
          blockId: 51,
          startAt: body.startAt,
          endAt: body.endAt,
          reason: body.reason,
        };
        return reply(block, 201);
      }
      case "DELETE /api/v1/owner/blocks/51":
        block = undefined;
        return reply(null);
      default:
        throw new Error(
          `Unexpected schedule QA route: ${request.method()} ${pathname}`,
        );
    }
  });
  const heading = (name) => page.getByRole("heading", { name, exact: true });
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto(`${base}/owner/schedule`);
  await heading("잡힌 일정이 없어요.").waitFor();
  await button("일정 추가").click();
  await heading("일정 추가").waitFor();
  await page
    .getByRole("combobox", { name: /작업 종류/ })
    .selectOption("56", { timeout: 6000 });
  await page.getByLabel("고객 휴대전화번호").fill("010-0000-0000");
  await page.getByLabel("방문 주소").fill("가상로");
  await button("주소 검색").click();
  await button("서울시 가상로 1").click();
  await button("예약 저장").click();
  await page.getByText(/영업시간 밖이에요/).waitFor();
  await page
    .getByRole("checkbox", { name: "영업시간 밖인 것을 확인했어요." })
    .check();
  await button("예약 저장").click();
  await page.getByText(/저장 여부를 확인하지 못했어요/).waitFor();
  assert.equal(
    await page.getByLabel("시작 시간", { exact: true }).isDisabled(),
    true,
  );
  assert.equal(await button("시간 비우기").isDisabled(), true);
  await button("같은 예약 요청 다시 확인").click();
  await page.getByText("방문 예약을 저장했어요.").waitFor();
  await page.getByText("예상 이동 18분 · 2.4km", { exact: true }).waitFor();
  const savedVisit = page.getByRole("button", { name: /가상 예약.*수리/ });
  await savedVisit.getByText("다음 방문").waitFor();
  await savedVisit.click();
  await heading("방문 상세").waitFor();
  await page.getByText("도착 전 연락").waitFor();
  assert.equal(
    await page.getByRole("link", { name: /고객 채팅|고객 접수 보기/ }).count(),
    0,
  );
  await page.getByRole("link", { name: "작업 정보 보기" }).click();
  await heading("방문 작업").waitFor();
  await page.getByRole("link", { name: "일정으로 돌아가기" }).click();
  await page.waitForURL("**/owner/schedule?date=2026-11-26");
  // 기준 시각은 서울 09:00. 막 끝난 예약과 확정 전 요청도 목록에는 남긴다.
  earlierVisits = [
    {
      ...visit,
      reservationId: 21,
      startAt: "2026-11-26T08:00:00+09:00",
      endAt: "2026-11-26T09:00:00+09:00",
    },
    {
      ...visit,
      reservationId: 22,
      status: "REQUESTED",
      startAt: "2026-11-26T10:00:00+09:00",
      endAt: "2026-11-26T11:00:00+09:00",
    },
  ];
  await page.reload();
  await page.getByText("남은 방문 1건").waitFor();
  assert.equal(await savedVisit.count(), 3);
  await savedVisit
    .filter({ hasText: "14:00" })
    .getByText("다음 방문")
    .waitFor();
  await page.goto(base + "/owner");
  await page.getByRole("link", { name: "남은 1곳" }).waitFor();
  assert.equal(await page.locator('a[href*="&visit="]').count(), 3);
  const next = page.getByRole("link", { name: /다음 방문/ });
  assert.equal(
    await next.getAttribute("href"),
    "/owner/schedule?date=2026-11-26&visit=11&from=home",
  );
  await next.click();
  await heading("방문 상세").waitFor();
  assert.equal(
    await page
      .getByRole("link", { name: "작업 정보 보기" })
      .getAttribute("href"),
    "/owner/visits/11?from=schedule&date=2026-11-26",
  );
  await button("예약 취소").click();
  await button("방문 상세로 돌아가기").click();
  await button("홈으로 돌아가기").click();
  await page.getByRole("link", { name: "전체 보기" }).click();
  await page
    .getByRole("tab", { name: "확인 필요 1", selected: true })
    .waitFor();
  await page.getByRole("link", { name: /온수 문의/ }).click();
  await button("시간 변경").click();
  await page.getByRole("link", { name: "이 문의로 예약 잡기" }).click();
  await button("접수 상세로 돌아가기").waitFor();
  await button("취소").click();
  await heading("접수 #14").waitFor();
  earlierVisits = [];
  otherVisit = {
    ...visit,
    reservationId: 12,
    inquiryId: 14,
    version: 1,
    isManual: false,
    customerName: "연결 예약",
    startAt: "2026-11-27T14:00:00+09:00",
    endAt: "2026-11-27T15:00:00+09:00",
    activeChange: { status: "REQUESTED", changeId: 92 },
  };
  await page.reload();
  await button("작업 확인").click();
  await page.getByRole("link", { name: "예약 확인" }).click();
  await page.waitForURL(
    "**/owner/schedule?date=2026-11-27&visit=12&from=inquiry",
  );
  await heading("방문 상세").waitFor();
  await button("변경 시간 제안").click();
  await button("방문 상세로 돌아가기").click();
  await button("접수 상세로 돌아가기").click();
  await heading("접수 #14").waitFor();
  // 날짜가 달라진 예약의 오래된 링크는 다른 예약을 열지 않는다.
  await page.goto(base + "/owner/schedule?date=2026-11-27&visit=11&from=home");
  for (const [name, path, title] of [
    ["고객 접수 보기", "inquiries/14", "접수 #14"],
    ["고객 채팅", "inquiries/14/chat", "고객과 대화"],
    ["작업 정보 보기", "visits/12", "방문 작업"],
  ]) {
    await page.getByRole("button", { name: /연결 예약/ }).click();
    await page.getByText("온수가 안 나와요").waitFor();
    await page.getByText("오후 방문 희망").waitFor();
    await button("변경 시간 제안").waitFor();
    await page.getByRole("link", { name }).click();
    await page.waitForURL(`**/owner/${path}?from=schedule&date=2026-11-27`);
    await heading(title).waitFor();
    await page.getByRole("link", { name: "일정으로 돌아가기" }).click();
    await page
      .getByRole("button", { name: "11월 27일 금요일", pressed: true })
      .waitFor();
  }
  otherVisit = undefined;
  await page.goto(base + "/owner/schedule");
  await button("변경 요청 1건").click();
  await heading("가상 예약 · 고객 변경 요청").waitFor();
  await page.getByText(/16시 이후 부탁드립니다/).waitFor();
  await button("새 시간 제안하기").click();
  await page.getByText(/이 요청의 상태가 바뀌었어요/).waitFor();
  assert.equal(await button("변경 시간 제안").isDisabled(), true);
  await button("변경 이력으로 돌아가기").click();
  await button("일정으로 돌아가기").click();
  proposal = { changeId: 91, status: "REQUESTED", proposed: null };
  await button("변경 요청 1건").click();
  await button("새 시간 제안하기").click();
  await page.getByLabel("시작 시간", { exact: true }).fill("16:00");
  await button("변경 시간 제안").click();
  await page.getByText("변경 제안 · 예약 유지", { exact: true }).waitFor();
  assert.match(await savedVisit.innerText(), /14:00/);
  await button("예약 변경 요청과 이력").click();
  await heading("가상 예약 · 고객 수락 대기").waitFor();
  await page.getByText(/수락 기한 · 2026-11-27 15:00/).waitFor();
  // Simulate a server-confirmed customer acceptance, not an optimistic owner edit.
  visit.startAt = "2026-11-26T16:00:00+09:00";
  visit.endAt = "2026-11-26T17:00:00+09:00";
  visit.travelMinutes = 6;
  visit.travelDistanceMeters = 850;
  visit.travelStatus = "CONFLICT";
  visit.activeChange = proposal = null;
  changeStatus = "APPLIED";
  version++;
  await page.reload();
  await savedVisit.waitFor();
  assert.match(await savedVisit.innerText(), /16:00/);
  await page
    .getByText("예상 이동 6분 · 850m · 이동시간 부족", { exact: true })
    .waitFor();
  visit.travelDistanceMeters = null;
  await page.reload();
  await page
    .getByText("예상 이동 6분 · 이동시간 부족", { exact: true })
    .waitFor();
  await button("예약 변경 요청과 이력").click();
  await heading("가상 예약 · 변경 확정").waitFor();
  await page.getByText(/새 예약 · 2026-11-26 16:00/).waitFor();
  await button("일정으로 돌아가기").click();
  await button("일정 추가").click();
  await button("시간 비우기").click();
  await page.getByLabel("사유 (선택)", { exact: true }).fill("검증 차단");
  await button("차단 시간 저장").click();
  await page.getByText(/확정 예약과 겹쳐요/).waitFor();
  await page
    .getByRole("checkbox", {
      name: "기존 예약을 유지하고 차단 시간을 추가해요.",
    })
    .check();
  await button("차단 시간 저장").click();
  const blockButton = page.getByRole("button", { name: /검증 차단/ });
  await blockButton.waitFor();
  await page.reload();
  await blockButton.click();
  await button("차단 시간 해제").click();
  await page.getByText("차단 시간을 해제했어요.").waitFor();
  // 고객 요청 없이 채팅에서 들어와 다음 날로 제안하는 경우
  otherVisit = {
    ...visit,
    reservationId: 12,
    customerName: "두번째 고객",
    version: 1,
    startAt: "2026-11-26T09:00:00+09:00",
    endAt: "2026-11-26T10:00:00+09:00",
  };
  await page.goto(`${base}/owner/schedule?change=11`);
  await heading("변경 시간 제안").waitFor();
  await button("변경 시간 제안").click();
  await page
    .getByText("현재 예약과 다른 날짜나 시간을 선택해 주세요.")
    .waitFor();
  await page.getByLabel("날짜", { exact: true }).fill("2026-11-27");
  await page.getByLabel("시작 시간", { exact: true }).fill("14:00");
  await button("변경 시간 제안").click();
  await page.getByText("변경 제안 · 예약 유지", { exact: true }).waitFor();
  assert.match(await savedVisit.innerText(), /16:00/);
  const other = page.getByRole("button", { name: /두번째 고객.*수리/ });
  await other.click();
  await button("변경 시간 제안").click();
  await page.getByLabel("시작 시간", { exact: true }).fill("11:00");
  await button("변경 시간 제안").click();
  await other.getByText("변경 제안 · 예약 유지").waitFor();
  // 다른 기기에서 바꾼 시간이 수락돼도 내 제안이 확정됐다고 알리지 않는다.
  otherChange.status = "APPLIED";
  otherVisit.activeChange = null;
  otherVisit.startAt = otherChange.proposedStartAt =
    "2026-11-26T12:00:00+09:00";
  otherVisit.endAt = "2026-11-26T13:00:00+09:00";
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await other.getByText(/12:00/).first().waitFor({ timeout: 12000 });
  assert.equal(await page.getByText("새 방문 시간이 확정됐어요.").count(), 0);
  // 먼저 보낸 제안도 계속 확인한다.
  visit.startAt = "2026-11-27T14:00:00+09:00";
  visit.endAt = "2026-11-27T15:00:00+09:00";
  changeStatus = "APPLIED";
  visit.activeChange = proposal = null;
  version++;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page
    .getByText("새 방문 시간이 확정됐어요.")
    .waitFor({ timeout: 12000 });
  await savedVisit.waitFor();
  assert.match(await savedVisit.innerText(), /14:00/);
  await savedVisit.click();
  await button("예약 취소").click();
  await page.getByLabel("취소 사유").fill("검증용 취소");
  await button("예약 취소").click();
  await heading("잡힌 일정이 없어요.").waitFor();
  if (process.env.OWNER_QA_SCREENSHOT)
    await page.screenshot({ path: process.env.OWNER_QA_SCREENSHOT });
  await page.setViewportSize({ width: 1280, height: 820 });
  await heading("일정").waitFor();
  assert.ok(reloaded >= 5);
  fallbackDenied = true;
  await page.reload();
  await page.waitForURL("**/owner/login?reason=expired");
  assert.deepEqual(errors, []);
  console.log(
    "PASS: timezone, server save/replay, travel distance, customer requests/history, stale request block, proposal preserves existing appointment, acceptance, cancellation and session expiry",
  );
} finally {
  await browser.close();
}
