import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE_PATH
    ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href
    : "playwright"
);
const base = process.env.PREVIEW_BASE_URL ?? "http://127.0.0.1:35115";
assert.equal(new URL(base).hostname, "127.0.0.1");
const api = process.env.PREVIEW_API_URL ?? "http://127.0.0.1:35116";
const link = "b".repeat(43);
const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL || "chrome",
});
const page = await browser.newPage({ viewport: { width: 390, height: 850 } });
const expires = new Date(Date.now() + 600_000).toISOString();
const issues = [];
const keys = [];
const startKeys = [];
let purpose,
  booked = false,
  verified = false,
  failSend = true,
  mismatch = true;
let version = 3;
let ownerReview = false;
let ownerHandling = false;
let requestPicture = false;
let delayDetail;
let autoHandoff = false;
let directRequested = false;
let intakeComplete = false;
let autoVisit = false;
let photoReview;
let replied = false;
const completedReply =
  "작업 종류는 사장님이 확인해서 정해 드릴게요. 지금까지 말씀하신 내용을 사장님께 전달했어요.";
const finalReply =
  "지금은 증상을 확인하기 어려워 사장님 확인이 필요해요. 남겨주신 내용을 바탕으로 상담을 이어가 주세요.";
let collecting = false;
let emptySlots = false;
const handoffCalls = [];
const preferenceCalls = [];
let recoveryListChanged = false;
let slotReads = 0;
let currentChange = null;
let expireProposal = false;
let adjustedSlot = null;
let reservationCanceled = false;
let sentCallback = null;
let visit = {
  name: null,
  phone: null,
  address: null,
  addressDetail: null,
  lat: null,
  lng: null,
  accessNote: null,
  workCategory: null,
};
const click = (name) => page.getByRole("button", { name, exact: true }).click();
const seen = (value) =>
  page.getByText(value, { exact: false }).first().waitFor();
const otp = () => page.getByLabel("문자 인증번호").fill("123456");
const shots = ".impeccable/review";
await mkdir(shots, { recursive: true });
page.on("pageerror", (error) => issues.push(error.message));
await page.route("**/*", (route) => {
  const origin = new URL(route.request().url()).origin;
  return [base, api].includes(origin) ? route.fallback() : route.abort();
});
await page.route(`${api}/**`, async (route) => {
  const req = route.request();
  const url = new URL(req.url());
  const path = url.pathname;
  const method = req.method();
  const headers = {
    "access-control-allow-origin": base,
    "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
    "access-control-allow-headers":
      "authorization, content-type, idempotency-key",
  };
  if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
  const respond = (result, status = 200, code = "OK") =>
    route.fulfill({
      status,
      headers,
      json: { success: status < 400, code, message: "", result },
    });
  const slot = (day) => ({
    startAt: `${day}T10:00:00+09:00`,
    endAt: `${day}T11:00:00+09:00`,
  });
  const confirmed = {
    reservationId: 71,
    status: "CONFIRMED",
    version: 1,
    ...slot(new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10)),
    notifications: [
      { recipient: "CUSTOMER", channel: "SMS", sendStatus: "FAILED" },
    ],
  };
  if (path === `/api/v1/public/intake/${link}`)
    return respond({
      businessName: "테스트 보일러",
      contactPhone: "020000000",
      customerNotice: "",
      serviceDescription: "",
      workCategories: ["REPAIR"],
      intakeAvailable: true,
      termsVersion: "test-v1",
    });
  if (path === `/api/v1/public/intake/${link}/inquiries`) {
    startKeys.push(req.headers()["idempotency-key"]);
    if (startKeys.length === 1) return route.abort();
    return respond(
      {
        inquiryId: 10,
        inquiryToken: "inq_test",
        expiresAt: expires,
      },
      200,
    );
  }
  const token = req.headers().authorization;
  if (path === "/api/v1/auth/verifications") {
    const body = req.postDataJSON();
    purpose = body.purpose;
    if (purpose === "CUSTOMER_VERIFY") {
      assert.equal(token, "Bearer inq_test");
      if (failSend) {
        failSend = false;
        return respond(null, 502, "VERIFICATION_SEND_FAILED");
      }
    } else {
      assert.equal(token, undefined);
      assert.equal(body.linkToken, link);
    }
    assert.equal(body.phone, "01000000000");
    return respond(
      {
        verificationId: 51,
        expiresAt: expires,
        resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
      },
      201,
    );
  }
  if (path === "/api/v1/auth/verifications/51/confirm") {
    if (purpose === "CUSTOMER_VERIFY") {
      if (mismatch) {
        mismatch = false;
        return respond({ attemptsLeft: 4 }, 400, "VERIFICATION_CODE_MISMATCH");
      }
      verified = true;
      return respond({
        purpose,
        inquiryId: 10,
        verifiedAt: new Date().toISOString(),
      });
    }
    return respond({
      purpose,
      accessToken: purpose === "INQUIRY_ACCESS" ? "cus_recovery" : "cus_lookup",
      expiresAt: expires,
    });
  }
  if (path === "/api/v1/customer/reservations") {
    assert.equal(token, "Bearer cus_lookup");
    return respond({ reservations: [confirmed] });
  }
  if (path === "/api/v1/customer/reservations/71") {
    assert.ok(
      ["Bearer cus_lookup", "Bearer inq_test", "Bearer inq_restored"].includes(
        token,
      ),
    );
    return respond({
      ...confirmed,
      address: "테스트 방문 주소",
      ...(adjustedSlot && { ...adjustedSlot, version: 2 }),
      ...(reservationCanceled && { status: "CANCELED", version: 3 }),
      activeChange: currentChange,
    });
  }
  if (path.startsWith("/api/v1/customer/reservations/71/")) {
    assert.ok(
      ["Bearer cus_lookup", "Bearer inq_test", "Bearer inq_restored"].includes(
        token,
      ),
    );
    if (path.endsWith("/addresses")) {
      assert.equal(url.searchParams.get("query"), "변경 주소");
      return respond({
        addresses: [{ address: "선택한 변경 주소", lat: 37.5, lng: 126.8 }],
      });
    }
    if (path.endsWith("/change-requests")) {
      const body = req.postDataJSON();
      assert.deepEqual(
        body.addressChange,
        expireProposal
          ? undefined
          : {
              address: "선택한 변경 주소",
              addressDetail: "2층",
              lat: 37.5,
              lng: 126.8,
            },
      );
      assert.equal(body.baseVersion, 1);
      assert.match(body.requestNote, /오후/);
      currentChange = {
        changeId: 13,
        status: "REQUESTED",
        requestNote: body.requestNote,
      };
      return respond(currentChange, 201);
    }
    if (path.endsWith("/13/accept")) {
      assert.equal(req.postDataJSON().baseVersion, 1);
      assert.equal(currentChange.status, "PROPOSED");
      if (expireProposal) {
        currentChange = null;
        return respond(null, 409, "CHANGE_EXPIRED");
      }
      adjustedSlot = currentChange.proposed;
      currentChange = null;
      return respond({ change: { changeId: 13, status: "APPLIED" } });
    }
    if (path.endsWith("/cancel")) {
      assert.equal(req.postDataJSON().version, 2);
      reservationCanceled = true;
      return respond({ reservationId: 71, status: "CANCELED" });
    }
  }
  if (path === "/api/v1/customer/inquiries") {
    assert.equal(token, "Bearer cus_recovery");
    return respond({
      inquiries: [
        {
          inquiryId: 10,
          status: "COLLECTING",
          symptom: "온수가 안 나와요",
          updatedAt: new Date().toISOString(),
        },
        {
          inquiryId: 11,
          status: recoveryListChanged ? "CLOSED" : "COLLECTING",
          symptom: "이전 목록의 상담",
          updatedAt: new Date().toISOString(),
        },
      ],
    });
  }
  if (path.endsWith("/access-token")) {
    assert.equal(token, "Bearer cus_recovery");
    if (path.includes("/11/")) {
      recoveryListChanged = true;
      return respond(null, 409, "INQUIRY_CLOSED");
    }
    return respond(
      { inquiryId: 10, inquiryToken: "inq_restored", expiresAt: expires },
      201,
    );
  }
  assert.ok(["Bearer inq_test", "Bearer inq_restored"].includes(token));
  if (path.endsWith("/callback-requests")) {
    sentCallback = req.postDataJSON();
    return respond(
      { handoffId: 22, requestType: "CALLBACK", status: "WAITING" },
      201,
    );
  }
  if (path.endsWith("/handoff-requests")) {
    assert.equal(method, "POST");
    assert.equal(token, "Bearer inq_test");
    handoffCalls.push(req.postData());
    directRequested = autoHandoff;
    ownerReview = true;
    return respond({ handoffId: 43, status: "WAITING" }, 200);
  }
  if (
    method === "POST" &&
    path.endsWith("/messages") &&
    req.postDataJSON().content?.startsWith("방문시간 상담 요청:")
  ) {
    assert.ok(ownerReview);
    preferenceCalls.push(req.postDataJSON());
    if (preferenceCalls.length === 1) return route.abort();
    return respond(
      { messageId: 16, aiStatus: "NONE", deliveryStatus: "SENT" },
      201,
    );
  }
  if (photoReview && path.endsWith("/photos"))
    return method === "GET"
      ? respond({ photos: [] })
      : respond({
          photoId: 17,
          uploadUrl: "https://test.s3.amazonaws.com/photo",
          method: "PUT",
          headers: {},
          expiresAt: expires,
        });
  if (photoReview && path.endsWith("/photos/17/complete"))
    return respond({ photoId: 17, uploadStatus: "DONE" });
  if (intakeComplete && path.endsWith("/fields"))
    return respond({
      version,
      fields: [
        {
          fieldKey: "symptom",
          source: "CUSTOMER",
          status: "CONFIRMED",
          value: "난방이 안되는거 같아요",
        },
      ],
    });
  if (photoReview === "timeout" && path.endsWith("/fields"))
    return respond({ version, fields: [] });
  if (photoReview && path.endsWith("/fields"))
    return respond({
      version,
      fields: [
        {
          fieldKey: "manufacturer",
          source: "PHOTO",
          status: "CONFIRMED",
          value: "귀뚜라미",
        },
        {
          fieldKey: "model",
          source: "PHOTO",
          status: "UNCONFIRMED",
          value: "확인불가모델",
        },
      ],
    });
  if ((autoHandoff || autoVisit) && path.endsWith("/messages")) {
    if (method === "POST") {
      if (photoReview) {
        assert.equal(token, "Bearer inq_test");
        assert.equal(path, "/api/v1/customer/inquiries/10/messages");
        const body = req.postDataJSON();
        if (replied) {
          assert.equal(body.content, "다른 모델이에요");
          return respond(
            { messageId: 5, aiStatus: "NONE", deliveryStatus: "SENT" },
            201,
          );
        }
        assert.deepEqual(body.photoIds, [17]);
      }
      ownerReview = autoHandoff;
      replied = true;
      return respond(
        {
          messageId: 3,
          aiStatus: photoReview === "owner" ? "NONE" : "PROCESSING",
          deliveryStatus: "SENT",
        },
        201,
      );
    }
    const reply = {
      messageId: 4,
      sender: "AI",
      content:
        photoReview === "safety"
          ? "안전한 곳에서 119 또는 가스 공급업체에 연락해 주세요."
          : photoReview === "failed"
            ? "사진을 분석하지 못했어요. 사진 없이도 상담을 이어갈 수 있어요. 불편한 증상을 알려주세요."
            : photoReview === "ready"
              ? "사진에서 이렇게 읽었어요.\n보일러 제조사: 귀뚜라미\n잘못 읽은 부분은 접수 화면에서 수정할 수 있어요.\n\n어떤 작업을 원하시나요?"
              : collecting && autoVisit
                ? "난방만 안 되나요, 아니면 온수도 안 나오나요?"
                : autoVisit
                  ? "방문 정보를 확인해 주세요."
                  : intakeComplete
                    ? completedReply
                    : finalReply,
      deliveryStatus: "SENT",
    };
    return respond({
      messages:
        replied &&
        !["owner", "timeout"].includes(photoReview) &&
        !url.searchParams.has("afterId")
          ? [reply]
          : [],
      hasMore: false,
    });
  }
  if (
    path.endsWith("/messages") &&
    method === "POST" &&
    booked &&
    !ownerHandling
  )
    return respond(null, 409, "INQUIRY_BOOKED");
  if (path.endsWith("/messages"))
    return method === "POST"
      ? respond({ messageId: 3, aiStatus: "NONE", deliveryStatus: "SENT" }, 201)
      : respond({
          messages:
            token === "Bearer inq_restored"
              ? [
                  {
                    messageId: 3,
                    sender: "CUSTOMER",
                    deliveryStatus: "SENT",
                    content: "온수가 안 나와요",
                    createdAt: new Date().toISOString(),
                    photos: [],
                  },
                  {
                    messageId: 4,
                    sender: "OWNER",
                    deliveryStatus: "SENT",
                    content: "복구된 테스트 대화입니다",
                    createdAt: new Date().toISOString(),
                    photos: [],
                  },
                ]
              : [],
          hasMore: false,
        });
  if (path.endsWith("/fields")) return respond({ version, fields: [] });
  if (path.endsWith("/addresses")) {
    assert.equal(url.searchParams.get("query"), "테스트로 10");
    return respond({
      addresses: [{ address: "테스트 방문 주소", lat: 37.5, lng: 127 }],
    });
  }
  if (path.endsWith("/visit-info")) {
    assert.equal(method, "PUT");
    const input = req.postDataJSON();
    assert.equal(input.version, version);
    assert.equal(input.address, "테스트 방문 주소");
    assert.equal(input.lat, 37.5);
    assert.equal(input.lng, 127);
    visit = { ...visit, ...input };
    return respond({ inquiryId: 10, version: ++version });
  }
  if (path.endsWith("/available-slots")) {
    slotReads++;
    assert.equal(url.searchParams.get("days"), "7");
    const next = new Date(Date.parse(url.searchParams.get("from")) + 86400_000)
      .toISOString()
      .slice(0, 10);
    return respond({
      workMinutes: 60,
      days: [
        {
          date: next,
          emptyReason: emptySlots ? "DAILY_LIMIT_REACHED" : null,
          slots: emptySlots ? [] : [slot(next)],
        },
      ],
    });
  }
  if (path.endsWith("/reservations")) {
    assert.ok(verified);
    keys.push(req.headers()["idempotency-key"]);
    booked = true;
    if (keys.length === 1) return route.abort();
    return respond(confirmed);
  }
  if (path.endsWith("/inquiries/10")) {
    const detail = {
      inquiryId: 10,
      version,
      status: ownerReview
        ? "OWNER_CHECK"
        : booked
          ? "BOOKED"
          : collecting
            ? "COLLECTING"
            : "SCHEDULING",
      handlerMode: ownerHandling || delayDetail ? "OWNER" : "AI",
      handoff:
        token === "Bearer inq_restored" && sentCallback
          ? { requestType: "CALLBACK" }
          : directRequested
            ? { requestType: "DIRECT_CHAT" }
            : null,
      nextAction: requestPicture
        ? "REQUEST_IMAGE"
        : intakeComplete
          ? "COMPLETE"
          : ownerReview || booked
            ? null
            : collecting
              ? "ASK_MORE_INFO"
              : "CHECK_SCHEDULE",
      phoneVerified: verified,
      visitInfo: visit,
      consents: [],
      reservation: booked ? { reservationId: 71 } : null,
    };
    if (delayDetail) await delayDetail.promise;
    return respond(detail);
  }
  issues.push(`unexpected: ${method} ${path}`);
  return respond(null, 404, "NOT_FOUND");
});
try {
  // 탭을 닫고 업체 링크로 새로 들어가는 경로. 같은 탭 재방문은 상담을 자동 복구한다.
  const open = async () => {
    if (page.url().startsWith(base))
      await page.evaluate(
        (key) => sessionStorage.removeItem(key),
        `ilro.customer.inquiry.${link}`,
      );
    return page.goto(`${base}/customer/${link}`);
  };
  const openVisit = async () => {
    await click("접수");
    await seen("접수 화면으로 넘어갈까요?");
    await click("접수로 이동");
  };
  await open();
  const privacy = page.getByLabel("개인정보 수집·이용 동의 (필수)");
  const start = page.getByRole("button", { name: "동의하고 문의 시작" });
  await start.waitFor();
  assert.ok(await start.isDisabled());
  await click("사진 수집·분석 동의 내용 보기");
  await seen("사진 전송은 선택이에요");
  assert.equal(await page.getByRole("checkbox").count(), 0);
  await click("내용 확인 · 돌아가기");
  assert.equal(
    await page.getByLabel("사진 수집·분석 동의 (선택)").isChecked(),
    false,
  );
  await privacy.check();
  await click("동의하고 문의 시작");
  await seen("상담 시작 결과를 확인하지 못했어요");
  assert.equal(
    await page
      .getByRole("button", { name: "동의하고 문의 시작", exact: true })
      .isEnabled(),
    true,
  );
  await click("동의하고 문의 시작");
  await page
    .getByRole("textbox", { name: "메시지", exact: true })
    .fill("온수가 안 나와요");
  await click("이전 화면");
  await seen("문의를 종료하시겠어요?");
  await click("계속 상담하기");
  assert.equal(
    await page.getByLabel("메시지", { exact: true }).inputValue(),
    "온수가 안 나와요",
  );
  const phoneMenu = page.getByRole("button", { name: "전화 메뉴" });
  const directCall = page.getByRole("link", { name: "업체로 전화하기" });
  await page
    .locator("main > header")
    .getByRole("button", { name: "전화 메뉴" })
    .waitFor();
  await phoneMenu.click();
  assert.equal(await directCall.getAttribute("href"), "tel:020000000");
  for (const width of [320, 1280, 390]) {
    await page.setViewportSize({ width, height: 850 });
    const box = await directCall.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width && box.height >= 44);
    await page.screenshot({ path: `${shots}/chat-phone-${width}.png` });
  }
  await page.keyboard.press("Escape");
  assert.equal(await directCall.isVisible(), false);
  assert.equal(sentCallback, null);
  assert.match(startKeys[0], /^[0-9a-f-]{36}$/);
  assert.deepEqual(startKeys, [startKeys[0], startKeys[0]]);
  await click("메시지 보내기");
  await click("접수");
  await click("계속 상담하기");
  assert.equal(
    await page.getByRole("button", { name: "접수 내용·방문정보 확인" }).count(),
    0,
  );
  assert.ok(await page.getByRole("button", { name: "직접 문의" }).isVisible());
  await openVisit();
  await page.getByLabel("이름", { exact: true }).fill("테스트");
  await page.getByLabel("휴대전화", { exact: true }).fill("01000000000");
  await page.getByLabel("방문 주소", { exact: true }).fill("테스트로 10");
  await click("주소 검색");
  await click("테스트 방문 주소");
  await click("이전 화면");
  version++;
  await openVisit();
  assert.equal(
    await page.getByLabel("방문 주소", { exact: true }).inputValue(),
    "테스트 방문 주소",
  );
  assert.equal(await page.getByText(/최신 방문정보:/).count(), 0);
  await click("접수 내용 확인");
  await seen("원하는 방문시간을 선택해 주세요.");
  collecting = true;
  await click("상담으로 돌아가기");
  await openVisit();
  await seen("접수 내용을 확인 중이에요");
  assert.equal(
    await page
      .getByRole("button", { name: "방문시간 선택", exact: true })
      .count(),
    0,
  );
  assert.ok(
    await page
      .getByRole("button", { name: "상담 이어서 하기", exact: true })
      .isEnabled(),
  );
  assert.equal(slotReads, 0);
  collecting = false;
  await click("예약 단계 다시 확인");
  await page
    .getByRole("button", { name: "방문시간 선택", exact: true })
    .and(page.locator("button:enabled"))
    .waitFor();
  ownerReview = true;
  await click("상담으로 돌아가기");
  await openVisit();
  await page
    .getByRole("button", { name: "방문 정보 수정", exact: true })
    .and(page.locator("button:not(:disabled)"))
    .waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "방문시간 선택", exact: true })
      .count(),
    0,
  );
  assert.ok(
    await page
      .getByRole("button", { name: "희망 방문시간 전달하기", exact: true })
      .isEnabled(),
  );
  await seen("사장님이 방문시간을 확인할 예정이에요.");
  assert.equal(slotReads, 0);
  await click("상담으로 돌아가기");
  ownerReview = false;
  emptySlots = true;
  verified = true; // 이미 인증한 고객이 희망 시간만 전달하는 경우
  await openVisit();
  await click("방문시간 선택");
  await click("상담에서 사장님께 문의하기");
  const preferredDate = new Date(Date.now() + 3 * 86400_000)
    .toISOString()
    .slice(0, 10);
  await page.getByLabel("방문 가능한 날짜").fill(preferredDate);
  await page.getByLabel("원하는 시간대").selectOption("오후");
  await click("희망 시간 전달");
  await seen("사장님 상담은 요청됐지만");
  assert.equal(await page.getByText("요청 완료", { exact: true }).count(), 0);
  await click("희망 시간 전달");
  await seen("요청 완료");
  assert.deepEqual(handoffCalls, [null, null]);
  assert.deepEqual(preferenceCalls, [
    {
      clientMsgId: preferenceCalls[0].clientMsgId,
      content: `방문시간 상담 요청: ${preferredDate} · 오후`,
      photoIds: [],
    },
    preferenceCalls[0],
  ]);
  assert.equal(keys.length, 0);
  await click("상담으로 돌아가기");
  await openVisit();
  await seen("사장님이 방문시간을 확인할 예정이에요.");
  emptySlots = false;
  verified = false; // 새 예약은 아래에서 인증 실패·재시도를 검증한다.
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.screenshot({
      path: `${shots}/live-booking-owner-review-${width}.png`,
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 390, height: 850 });
  await click("상담으로 돌아가기");
  ownerReview = false;
  await openVisit();
  await click("방문시간 선택");
  await seen("원하는 시간대가 없으신가요?");
  assert.equal(
    await page.getByRole("button", { name: /시간이 안 맞아요/ }).count(),
    0,
  );
  await page.getByRole("radio").first().check();
  await click("선택한 시간 확인");
  assert.equal(
    await page.getByLabel("휴대전화번호").inputValue(),
    "010-••••-0000",
  );
  await click("인증번호 받기");
  await seen("문자를 보내지 못했어요");
  await click("인증번호 받기");
  const resend = page.getByRole("button", { name: /초 후 다시 받기/ });
  await resend.waitFor();
  assert.ok(await resend.isDisabled());
  assert.equal(
    await page.getByText(/번호를 바꾸면|시간·방문정보 수정/).count(),
    0,
  );
  await otp();
  await click("인증번호 확인");
  await seen("남은 입력 4회");
  await page.screenshot({
    path: `${shots}/live-booking-mobile.png`,
    fullPage: true,
  });
  await click("인증번호 확인");
  await seen("인증 완료");
  assert.equal(
    await page.getByRole("button", { name: "시간·방문정보 수정" }).count(),
    0,
  );
  ownerReview = true;
  await click("이 시간으로 예약 확정");
  await seen("사장님이 직접 확인 중인 문의예요");
  assert.equal(keys.length, 0);
  await click("상담으로 돌아가기");
  await openVisit();
  await seen("사장님이 방문시간을 확인할 예정이에요.");
  await click("상담으로 돌아가기");
  ownerReview = false;
  await openVisit();
  await click("방문시간 선택");
  await page.getByRole("radio").first().check();
  await click("선택한 시간 확인");
  await click("이 시간으로 예약 확정");
  await click("예약 결과 다시 확인");
  await seen("방문 예약이 확정됐어요");
  await seen("문자·알림 발송은 다시 확인");
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
  await click("사장님과 채팅");
  const input = page.getByRole("textbox", { name: "메시지", exact: true });
  const readOnly = page.getByRole("heading", {
    name: "문의 내역",
    exact: true,
  });
  const direct = page.getByRole("heading", {
    name: "사장님과 상담",
    exact: true,
  });
  await readOnly.waitFor();
  assert.ok(!(await input.isEditable()));
  assert.equal(await input.getAttribute("placeholder"), "사장님 연락 대기 중");
  ownerHandling = true;
  await direct.waitFor({ timeout: 10000 });
  assert.ok(await input.isEditable());
  await page.screenshot({ path: `${shots}/customer-owner-profile.png` });
  await input.fill("방문 전에 연락 주세요");
  // 사장님 응대 중 시작한 조회를 409가 도착한 뒤에 반환한다.
  delayDetail = Promise.withResolvers();
  const pendingDetail = await page.waitForRequest(
    (req) => req.method() === "GET" && req.url().endsWith("/inquiries/10"),
    { timeout: 10000 },
  );
  ownerHandling = false;
  await click("메시지 보내기");
  await seen("예약이 확정돼 메시지를 보내지 못했어요.");
  delayDetail.resolve();
  delayDetail = undefined;
  assert.ok((await pendingDetail.response())?.ok());
  await assert.rejects(direct.waitFor({ timeout: 600 }), {
    name: "TimeoutError",
  });
  await readOnly.waitFor({ timeout: 10000 });
  assert.ok(!(await input.isEditable()));
  assert.equal(await input.inputValue(), "방문 전에 연락 주세요");
  ownerHandling = true;
  await direct.waitFor({ timeout: 10000 });
  assert.ok(await input.isEditable());
  await input.fill("네! 화요일 오후 2시 괜찮습니다.");
  await click("메시지 보내기");
  await seen("네! 화요일 오후 2시 괜찮습니다.");
  const proposedDay = new Date(Date.now() + 3 * 86400_000)
    .toISOString()
    .slice(0, 10);
  currentChange = {
    changeId: 13,
    status: "PROPOSED",
    expiresAt: expires,
    proposed: {
      startAt: `${proposedDay}T14:00:00+09:00`,
      endAt: `${proposedDay}T15:00:00+09:00`,
    },
  };
  await page.getByRole("button", { name: /사장님이 제안한 시간/ }).click();
  await seen("사장님이 새 시간을 제안했어요");
  await seen("10:00");
  assert.equal(adjustedSlot, null);
  await click("제안 시간 수락");
  await seen("예약 시간이 변경됐어요");
  await click("사장님과 채팅");
  await direct.waitFor();
  await click("내 예약");
  await seen("14:00");
  await click("접수 내용 확인·수정");
  await page.getByRole("button", { name: "추가·수정" }).waitFor();
  await click("내 예약");
  await seen("14:00");
  adjustedSlot = null; // 아래부터는 별도의 주소 변경·만료 시나리오
  ownerHandling = false;
  await open();
  await click("내 문의");
  await click("기존 예약 조회");
  await page
    .getByRole("heading", { name: "휴대전화 번호를 확인해 주세요" })
    .waitFor();
  await page.getByLabel("휴대전화번호").fill("010-0000-0000");
  await click("인증번호 받기");
  await otp();
  await click("인증번호 확인");
  await page.getByRole("heading", { name: "내 예약을 확인해요" }).waitFor();
  await page.screenshot({
    path: `${shots}/figma-c21-lookup.png`,
    fullPage: true,
  });
  await page.getByRole("button", { name: /· 확정/ }).click();
  await seen("테스트 방문 주소");
  assert.equal(
    await page
      .getByRole("button", {
        name: /최신 예약 다시 확인|변경 이력 보기|예약 다시 불러오기/,
      })
      .count(),
    0,
  );
  await click("예약 변경 요청");
  await page.getByRole("heading", { name: "예약을 변경할까요?" }).waitFor();
  await page.screenshot({
    path: `${shots}/figma-c10-change-request.png`,
    fullPage: true,
  });
  await page.getByLabel("희망 시간대").fill("오후 2시");
  await page.getByText("방문 주소도 변경할까요?", { exact: true }).click();
  await page.getByLabel("변경할 방문주소 (선택)").fill("변경 주소");
  await click("주소 검색");
  await click("선택한 변경 주소 선택");
  await page.getByLabel("상세주소 (선택)").fill("2층");
  await click("변경 요청 보내기");
  await seen("기존 방문시간이 유지돼요");
  await seen("10:00");
  await page.screenshot({
    path: `${shots}/figma-c12-change-pending.png`,
    fullPage: true,
  });
  const nextDay = new Date(Date.now() + 2 * 86400_000)
    .toISOString()
    .slice(0, 10);
  currentChange = {
    ...currentChange,
    status: "PROPOSED",
    expiresAt: expires,
    proposed: {
      startAt: `${nextDay}T14:00:00+09:00`,
      endAt: `${nextDay}T15:00:00+09:00`,
      address: "선택한 변경 주소 2층",
    },
  };
  await click("제안 상태 다시 확인");
  await seen("제안 시간:");
  await seen("10:00");
  const proposal = currentChange;
  await page.screenshot({
    path: `${shots}/figma-c24-address-proposal.png`,
    fullPage: true,
  });
  expireProposal = true;
  await click("주소·시간 변경 수락");
  await seen("최신 예약을 확인한 뒤");
  assert.equal(adjustedSlot, null);
  await click("예약 다시 불러오기");
  await seen("새 희망 시간을 골라 주세요");
  await page.getByRole("button", { name: "다시 변경 요청 보내기" }).waitFor();
  await page.screenshot({
    path: `${shots}/figma-c20-expired.png`,
    fullPage: true,
  });
  await page.getByLabel("희망 시간대").fill("오후 3시");
  await click("다시 변경 요청 보내기");
  await seen("기존 방문시간이 유지돼요");
  expireProposal = false;
  currentChange = proposal;
  await click("제안 상태 다시 확인");
  await click("주소·시간 변경 수락");
  await seen("14:00");
  await seen("주소와 시간이 변경됐어요");
  await seen("이전 방문주소: 테스트 방문 주소");
  await page.getByText("선택한 변경 주소 2층", { exact: true }).waitFor();
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  await page.screenshot({
    path: `${shots}/live-booking-desktop.png`,
    fullPage: true,
  });
  await open();
  await click("내 문의");
  await click("문의로 가기");
  await page.getByLabel("휴대전화번호").fill("01000000000");
  await click("인증번호 받기");
  await otp();
  await click("인증번호 확인");
  const outdated = page.getByRole("button", { name: /이전 목록의 상담/ });
  await outdated.click();
  await seen("이 내역은 더 이상 열 수 없어요");
  assert.equal(await outdated.count(), 0);
  await click("목록 다시 불러오기");
  const closed = page.getByRole("button", { name: /종료된 상담/ });
  await closed.waitFor();
  assert.equal(await closed.isDisabled(), true);
  ownerHandling = true;
  await page.getByRole("button", { name: /온수가 안 나와요/ }).click();
  await seen("복구된 테스트 대화입니다");
  await direct.waitFor();
  await page.getByRole("log").getByText("사장님", { exact: true }).waitFor();
  const callback = page.getByRole("button", {
    name: "전화 회신 요청",
    exact: true,
  });
  assert.equal(await callback.isVisible(), false);
  await phoneMenu.click();
  assert.equal(sentCallback, null);
  await click("전화 회신 요청");
  await page.getByRole("dialog", { name: "사장님 연락받기" }).waitFor();
  assert.equal(
    await page.getByText("상담으로 돌아가기", { exact: true }).count(),
    0,
  );
  const callbackPhone = page.getByLabel("회신받을 휴대전화번호");
  await callbackPhone.and(page.locator("input:not(:disabled)")).waitFor();
  assert.equal(await page.getByLabel("회신받을 이름").inputValue(), "테스트");
  assert.equal(await callbackPhone.inputValue(), "01000000000");
  await page.setViewportSize({ width: 390, height: 850 });
  await page.screenshot({
    path: `${shots}/figma-c16-callback.png`,
    fullPage: true,
  });
  await callbackPhone.fill("010-0000-1111");
  await click("전화 회신 요청 보내기");
  await seen("전화 회신을 요청했어요");
  await seen("복구된 테스트 대화입니다");
  assert.deepEqual(sentCallback, { name: "테스트", phone: "01000001111" });
  await phoneMenu.click();
  assert.equal(await directCall.isVisible(), true);
  assert.equal(
    await page.getByRole("button", { name: "회신 요청 완료" }).isDisabled(),
    true,
  );
  await page.keyboard.press("Escape");
  assert.equal(visit.phone, "01000000000");
  ownerReview = true;
  const readsBeforeLookup = slotReads;
  await openVisit();
  await click("내 예약");
  await page.getByRole("heading", { name: "예약 상세" }).waitFor();
  await seen("14:00");
  await page.getByText("71", { exact: true }).waitFor();
  await click("예약 취소");
  await click("예약 유지");
  assert.equal(reservationCanceled, false);
  await click("예약 취소");
  await page
    .getByRole("heading", { name: "이 방문 예약을 취소할까요?" })
    .waitFor();
  await page.screenshot({
    path: `${shots}/figma-c22-cancel.png`,
    fullPage: true,
  });
  await click("예약 취소하기");
  await seen("예약이 취소됐어요.");
  await page.getByText("취소된 예약", { exact: true }).waitFor();
  await page.screenshot({
    path: `${shots}/figma-c23-canceled.png`,
    fullPage: true,
  });
  assert.equal(slotReads, readsBeforeLookup);
  assert.equal(keys.length, 2);

  autoVisit = true;
  booked = false;
  ownerHandling = false;
  ownerReview = false;
  await page.setViewportSize({ width: 320, height: 360 });
  const now = Date.now();
  await page.clock.install({ time: new Date(now) });
  await page.clock.pauseAt(new Date(now + 1000));
  await open();
  await privacy.check();
  await click("동의하고 문의 시작");
  await input.fill("방이 춥다고요");
  await click("메시지 보내기");
  await seen("덕구가 맞는 답변을 고민하고 있어요!");
  await page.clock.runFor(4000);
  const ready = page.getByRole("dialog", {
    name: "필수 정보가 모두 수집됐어요",
  });
  await ready.waitFor();
  await page.clock.runFor(4500);
  assert.ok(await ready.isVisible());
  await click("계속 상담하기");
  await page.clock.runFor(4000);
  assert.ok(await input.isEditable());
  assert.equal(await ready.isVisible(), false);
  await openVisit();
  await click("상담으로 돌아가기");
  await page.clock.runFor(4000);
  assert.equal(await ready.isVisible(), false);

  autoVisit = false;
  replied = false;
  autoHandoff = true;
  await open();
  await privacy.check();
  await click("동의하고 문의 시작");
  await input.fill("난방이 잘 안되는거 같아요");
  await click("메시지 보내기");
  await seen("덕구가 맞는 답변을 고민하고 있어요!");
  await page.clock.runFor(4000);
  await seen(finalReply);
  await page.getByRole("heading", { name: "사장님 확인 대기" }).waitFor();
  assert.equal(await direct.count(), 0);
  const askOwner = page.getByRole("button", { name: "직접 문의", exact: true });
  const profile = page
    .getByRole("status")
    .filter({ hasText: "사장님 답변 대기 중" });
  assert.equal(await page.locator('img[src*="deokgu"]').count(), 0);
  const feed = page.getByRole("log").locator("..");
  await feed.evaluate((el) => (el.scrollTop = 0));
  const top = await profile.boundingBox();
  assert.ok(top && top.y >= 0);
  await feed.evaluate((el) => (el.scrollTop = el.scrollHeight));
  assert.ok(await feed.evaluate((el) => el.scrollTop > 0));
  assert.deepEqual(await profile.boundingBox(), top);
  const button = await askOwner.boundingBox();
  assert.ok(
    button.y >= 0 && button.y + button.height <= (await feed.boundingBox()).y,
  );
  const beforeRequest = handoffCalls.length;
  await askOwner.click();
  await click("직접 문의하기");
  await seen("사장님에게 직접 상담 요청을 전달했어요.");
  await page.clock.runFor(4000);
  assert.equal(handoffCalls.length, beforeRequest + 1);
  assert.equal(await askOwner.count(), 0);
  ownerHandling = true;
  await page.clock.runFor(4000);
  await direct.waitFor();
  assert.equal(await page.locator('img[src*="deokgu"]').count(), 0);
  assert.ok(
    await page
      .getByRole("status")
      .filter({ hasText: "사장님과 직접 상담 중" })
      .locator('img[src*="shop-active"]')
      .isVisible(),
  );
  directRequested = ownerHandling = ownerReview = false;
  await page.clock.runFor(4000);
  await page.getByRole("heading", { name: "덕구와 상담" }).waitFor();
  assert.ok(await page.locator('img[src*="deokgu"]').isVisible());
  assert.ok(await input.isEditable());
  assert.equal(
    await page.getByText("사장님 확인을 기다리고 있어요").count(),
    0,
  );
  intakeComplete = true;
  ownerReview = replied = false;
  await open();
  await privacy.check();
  await click("동의하고 문의 시작");
  await input.fill("잘 모르겠어요");
  await click("메시지 보내기");
  await seen("덕구가 맞는 답변을 고민하고 있어요!");
  await page.clock.runFor(4000);
  await seen("사장님이 확인할 예정이에요.");
  assert.ok(await input.isEditable());
  const reply = page.getByText(completedReply);
  for (const width of [320, 1440, 390]) {
    await page.setViewportSize({ width, height: width === 320 ? 360 : 850 });
    // 마지막 말풍선 뒤에 응대 전환 구분선이 있어 작은 화면에서는 위로 스크롤한다.
    await reply.scrollIntoViewIfNeeded();
    const bubble = await reply.boundingBox();
    const header = await page.locator("main > header").boundingBox();
    assert.ok(bubble.y >= header.y + header.height);
    assert.ok(bubble.y + bubble.height <= (await input.boundingBox()).y);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  await page.screenshot({ path: `${shots}/customer-chat-handoff.png` });
  await page.clock.runFor(4000);
  assert.ok(await input.isEditable());
  assert.ok(await reply.isVisible());
  assert.equal(
    await page.getByText("사장님 확인을 기다리고 있어요").count(),
    0,
  );
  await openVisit();
  await seen("난방이 안되는거 같아요");
  await click("상담으로 돌아가기");
  assert.ok(await input.isEditable());
  await click("이전 화면");
  await click("예, 나가기");
  await start.waitFor();
  assert.ok(await start.isDisabled());
  assert.equal(await privacy.isChecked(), false);
  await page.route("https://test.s3.amazonaws.com/photo", (route) =>
    route.fulfill({
      status: 200,
      headers: {
        "access-control-allow-origin": base,
        "access-control-allow-methods": "OPTIONS, PUT",
        "access-control-allow-headers": "content-type",
      },
    }),
  );
  intakeComplete = false;
  const manualRequests = handoffCalls.length;
  collecting = true;
  autoVisit = true;
  autoHandoff = ownerReview = replied = false;
  await open();
  await privacy.check();
  await page.getByLabel("사진 수집·분석 동의 (선택)").check();
  await click("동의하고 문의 시작");
  await input.fill("방이 안 따뜻해요");
  await click("메시지 보내기");
  await seen("덕구가 맞는 답변을 고민하고 있어요!");
  await page.clock.runFor(4000);
  await seen("사진 없이도 괜찮아요.");
  requestPicture = true;
  await page.clock.runFor(4000);
  await input.fill("온수도 안 나와요");
  await click("사진 추가");
  await page.getByRole("heading", { name: "사진 보완" }).waitFor();
  requestPicture = false;
  booked = true;
  await page.clock.runFor(4000);
  await readOnly.waitFor();
  ownerHandling = true;
  await page.clock.runFor(4000);
  await direct.waitFor({ timeout: 5000 });
  assert.equal(await input.inputValue(), "온수도 안 나와요");
  booked = ownerHandling = false;
  collecting = false;
  for (photoReview of ["owner", "ready", "timeout", "failed", "safety"]) {
    collecting = photoReview === "failed" || photoReview === "timeout";
    autoVisit = photoReview === "ready" || collecting;
    autoHandoff = !autoVisit;
    ownerReview = replied = false;
    await open();
    await privacy.check();
    await page.getByLabel("사진 수집·분석 동의 (선택)").check();
    await click("동의하고 문의 시작");
    await page
      .getByLabel("사진 파일 선택")
      .setInputFiles("public/customer/deokgu.png");
    await click("메시지 보내기");
    if (photoReview !== "owner")
      await seen("덕구가 맞는 답변을 고민하고 있어요!");
    if (photoReview === "safety") {
      await page.clock.runFor(4000);
      await seen("119 또는 가스 공급업체");
      await page.clock.runFor(4000);
      assert.equal(await page.getByText(/이 내용이 맞나요/).count(), 0);
      assert.ok(await input.isEditable());
      continue;
    }
    if (photoReview !== "ready") {
      await page.clock.runFor(16000);
      await seen(
        photoReview === "owner"
          ? "사장님이 확인할 예정이에요."
          : photoReview === "failed"
            ? "사진을 분석하지 못했어요."
            : "사진 확인이 늦어지고 있어요.",
      );
      assert.equal(
        await page.getByText(/사진은 사장님께 함께 전달/).count(),
        0,
      );
      assert.equal(
        await page.getByText(/제조사: 귀뚜라미|증상:|이 내용이 맞나요/).count(),
        0,
      );
    } else {
      await page.clock.runFor(4000);
      await seen("사진에서 이렇게 읽었어요.");
      await seen("제조사: 귀뚜라미");
    }
    await page.clock.runFor(4000);
    assert.equal(await page.getByText(/확인불가모델/).count(), 0);
    assert.equal(await ready.isVisible(), false);
    assert.ok(await input.isEditable());
    await input.fill("다른 모델이에요");
    await click("메시지 보내기");
    await page.getByRole("log").getByText("다른 모델이에요").waitFor();
    assert.equal(await page.getByText(/이 내용이 맞나요/).count(), 0);
    assert.ok(await input.isEditable());
    assert.equal(handoffCalls.length, manualRequests);
  }
  assert.deepEqual(issues, []);
  console.log(
    "PASS: photo review, correction and timeout, AI stage gates, chat handoff, booking, SMS retry, recovery, callback, reservation change and cancellation.",
  );
} finally {
  await browser.close();
}
