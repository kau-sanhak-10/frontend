import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomInt } from "node:crypto";
import { pathToFileURL } from "node:url";
import { setTimeout } from "node:timers/promises";

const fresh = process.argv.includes("--fresh");
const stageSafety = process.argv.includes("--stage-safety");
const ownerRoundTrip =
  stageSafety || process.argv.includes("--owner-roundtrip");
function loopbackPort(value, fallback) {
  const port = value ?? String(fallback);
  assert.ok(/^[1-9]\d{0,4}$/.test(port) && Number(port) <= 65535);
  return port;
}
const webPort = loopbackPort(
  process.env.ILRO_QA_WEB_PORT,
  ownerRoundTrip ? 35232 : fresh ? 35142 : 35120,
);
const apiPort = loopbackPort(
  process.env.ILRO_QA_API_PORT,
  ownerRoundTrip ? 35231 : fresh ? 35141 : 35116,
);
const base = `http://127.0.0.1:${webPort}`;
const api = `http://127.0.0.1:${apiPort}`;
const backend =
  process.env.ILRO_QA_API_CONTAINER ??
  (ownerRoundTrip
    ? "ilro-qa03-nov30-api"
    : fresh
      ? "ilro-booking-fresh-nov20"
      : "ilro-wbs-nov19-api");
const fixtureContainer = /^ilro-(?:qa|booking|wbs)[a-z0-9-]+$/;
assert.ok(fixtureContainer.test(backend), "격리 API 컨테이너만 사용해요.");
const inspect = (format, container) =>
  execFileSync("docker", ["inspect", "-f", format, container], {
    encoding: "utf8",
  }).trim();
assert.equal(inspect("{{.State.Running}}", backend), "true");
const localBindings = JSON.parse(
  inspect("{{json .HostConfig.PortBindings}}", backend),
);
assert.ok(
  Object.values(localBindings ?? {})
    .flat()
    .some(
      ({ HostIp, HostPort }) => HostIp === "127.0.0.1" && HostPort === apiPort,
    ),
  "API 컨테이너에 지정한 로컬 포트가 연결돼야 해요.",
);
const binding = inspect(
  '{{range .Config.Env}}{{if or (eq (index (split . "=") 0) "SPRING_PROFILES_ACTIVE") (eq (index (split . "=") 0) "AI_MODE") (eq (index (split . "=") 0) "DB_URL")}}{{println .}}{{end}}{{end}}',
  backend,
).split(/\r?\n/);
assert.ok(
  binding.includes("SPRING_PROFILES_ACTIVE=local") &&
    binding.includes("AI_MODE=fake"),
  "Spring local 프로필과 테스트 AI가 필요해요.",
);
const databaseBinding = binding
  .find((entry) => entry.startsWith("DB_URL="))
  ?.match(/^DB_URL=jdbc:postgresql:\/\/([a-z0-9-]+)(?::\d+)?\/([a-z0-9_]+)$/);
assert.ok(
  databaseBinding && fixtureContainer.test(databaseBinding[1]),
  "Spring과 같은 격리 PostgreSQL을 사용해야 해요.",
);
const [, postgres, database] = databaseBinding;
assert.equal(inspect("{{.State.Running}}", postgres), "true");
assert.equal(
  inspect("{{.HostConfig.NetworkMode}}", postgres),
  inspect("{{.HostConfig.NetworkMode}}", backend),
  "Spring과 PostgreSQL은 같은 테스트 네트워크에 있어야 해요.",
);
for (const url of [base, `${api}/actuator/health`]) {
  assert.ok(
    (
      await fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(5_000),
      })
    ).ok,
    "격리 프론트와 Spring을 먼저 실행해 주세요.",
  );
}
const link = randomBytes(32).toString("base64url");
const number = () => `0100000${String(randomInt(10_000)).padStart(4, "0")}`;
const phone = number();
let ownerPhone = number();
while (ownerPhone === phone) ownerPhone = number();
const address = "경기 고양시 덕양구 항공대학로 76";
const originalAddressDetail = "기존 방문지 검증동";
const originalAccessNote = "기존 방문지 출입 검증 문구";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE_PATH
    ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href
    : "playwright"
);
const query = (sql) =>
  execFileSync(
    "docker",
    [
      "exec",
      postgres,
      "psql",
      "-U",
      "ilro",
      "-d",
      database,
      "-v",
      "ON_ERROR_STOP=1",
      "-Atc",
      sql,
    ],
    { encoding: "utf8" },
  ).trim();
query(`
    INSERT INTO owner (business_name, phone, link_token, approval_status, status,
      address, lat, lng, auto_booking_enabled, buffer_minutes)
    VALUES ('브라우저 통합 테스트 업체', '${ownerPhone}', '${link}', 'APPROVED', 'ACTIVE',
      '${address}', 37.6000000, 126.8650000, true, 15);
    INSERT INTO owner_business_hour (owner_id, day_of_week, open_time, close_time, is_closed)
    SELECT id, day, '09:00', '18:00', false
    FROM owner CROSS JOIN generate_series(1, 7) AS day WHERE link_token = '${link}';
    INSERT INTO owner_work_type (owner_id, work_category, duration_minutes, is_active, auto_booking_allowed)
    SELECT id, 'REPAIR', 60, true, true FROM owner WHERE link_token = '${link}';
    INSERT INTO owner_service_area(owner_id, region_code, region_name)
    SELECT id, '41281', '고양시 덕양구' FROM owner WHERE link_token = '${link}';
  `);

const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL || "chrome",
});
async function isolatedPage() {
  const tab = await browser.newPage({ viewport: { width: 390, height: 850 } });
  await tab.route("**/*", (route) => {
    const origin = new URL(route.request().url()).origin;
    return [base, api].includes(origin) ? route.continue() : route.abort();
  });
  return tab;
}
const page = await isolatedPage();
const click = (name, tab = page) =>
  tab.getByRole("button", { name, exact: true }).click();
const seen = (value, tab = page) =>
  tab.getByText(value, { exact: false }).first().waitFor();
const bookingPath = /\/api\/v1\/customer\/inquiries\/\d+\/reservations$/;
const bookingResponse = (res) =>
  res.url().startsWith(api) &&
  bookingPath.test(res.url()) &&
  res.request().method() === "POST";

function otpCodes(customerPhone = phone) {
  const messages = execFileSync("docker", ["logs", backend], {
    encoding: "utf8",
    maxBuffer: 8_000_000,
  });
  const maskedPhone = `010\\*\\*\\*\\*${customerPhone.slice(-4)}`;
  return [
    ...messages.matchAll(
      new RegExp(`${maskedPhone}, message=\\[일로\\] 인증번호는 (\\d{6})`, "g"),
    ),
  ];
}

async function readLocalOtp(index, customerPhone = phone) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const codes = otpCodes(customerPhone);
    if (codes.length > index) return codes.at(-1)[1];
    await setTimeout(250);
  }
  throw new Error("격리 서버의 테스트 문자 기록을 찾지 못했어요.");
}

async function prepareBooking(tab, customerPhone, addOriginalNotes = false) {
  await tab.goto(`${base}/customer/${link}`);
  await tab.getByLabel("개인정보 수집·이용 동의 (필수)").check();
  await click("동의하고 문의 시작", tab);
  await tab
    .getByRole("textbox", { name: "메시지", exact: true })
    .fill("온수가 나오지 않습니다. 테스트 수리 문의입니다.");
  await click("메시지 보내기", tab);
  await seen("방문 가능한 시간을 골라 주세요", tab);
  await tab
    .getByRole("dialog", { name: "필수 정보가 모두 수집됐어요" })
    .waitFor();
  await click("접수로 이동", tab);
  await tab.getByLabel("이름", { exact: true }).fill("검증고객");
  await tab.getByLabel("휴대전화", { exact: true }).fill(customerPhone);
  await tab.getByRole("combobox").selectOption("REPAIR");
  await tab.getByLabel("방문 주소", { exact: true }).fill("항공대학로 76");
  await click("주소 검색", tab);
  await click(address, tab);
  if (addOriginalNotes) {
    await tab.getByLabel(/상세 주소/).fill(originalAddressDetail);
    await tab.getByLabel(/추가 요청/).fill(originalAccessNote);
  }
  const [saved] = await Promise.all([
    tab.waitForResponse(
      (res) =>
        res.url().startsWith(api) &&
        res.url().endsWith("/visit-info") &&
        res.request().method() === "PUT",
    ),
    click("접수 내용 확인", tab),
  ]);
  assert.equal(saved.status(), 200);
  await seen("원하는 방문시간을 선택해 주세요.", tab);
  await click("방문시간 선택", tab);
  await tab.getByRole("radio").first().check();
  await click("선택한 시간 확인", tab);
  return saved;
}

try {
  await prepareBooking(page, phone);
  let attempt = otpCodes().length;
  await click("인증번호 받기");
  const code = await readLocalOtp(attempt);
  const otp = page.getByLabel("문자 인증번호");
  await otp.fill(code === "000000" ? "111111" : "000000");
  await click("인증번호 확인");
  await seen("인증번호가 맞지 않아요");
  await otp.fill(code);
  await click("인증번호 확인");
  let droppedConfirmation;
  await page.route(bookingPath, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const response = await route.fetch();
    droppedConfirmation = {
      status: response.status(),
      id: (await response.json()).result?.reservationId,
      key: route.request().headers()["idempotency-key"],
    };
    await route.abort();
  });
  await click("이 시간으로 예약 확정");
  await seen("같은 요청으로 결과를 다시 확인해요");
  await page.unroute(bookingPath);
  assert.equal(droppedConfirmation?.status, 201);
  assert.ok(droppedConfirmation.id && droppedConfirmation.key);
  const reservationId = Number(droppedConfirmation.id);
  assert.ok(Number.isSafeInteger(reservationId) && reservationId > 0);
  // Only the delivery outcome is injected: the reservation and its queued SMS
  // must already exist, and the replay must read both from PostgreSQL.
  const failedDelivery = query(`
    UPDATE notification SET send_status='FAILED', attempt_count=1
    WHERE ref_type='RESERVATION' AND ref_id=${reservationId}
      AND event_type='RESERVATION_CONFIRMED' AND recipient='CUSTOMER'
      AND channel='SMS' AND send_status='PENDING'
      AND owner_id=(SELECT id FROM owner WHERE link_token='${link}')
    RETURNING id;
  `).split("\n")[0];
  assert.match(failedDelivery, /^\d+$/);
  const [replayed] = await Promise.all([
    page.waitForResponse(bookingResponse),
    click("예약 결과 다시 확인"),
  ]);
  assert.equal(replayed.status(), 200);
  assert.equal(
    replayed.request().headers()["idempotency-key"],
    droppedConfirmation.key,
  );
  const replayedBooking = (await replayed.json()).result;
  assert.equal(replayedBooking.reservationId, droppedConfirmation.id);
  assert.equal(replayedBooking.status, "CONFIRMED");
  assert.deepEqual(
    replayedBooking.notifications.filter(
      ({ recipient, channel }) => recipient === "CUSTOMER" && channel === "SMS",
    ),
    [{ recipient: "CUSTOMER", channel: "SMS", sendStatus: "FAILED" }],
  );
  await seen("방문 예약이 확정됐어요");
  await seen("안내 문자·알림 발송은 다시 확인 중이에요");
  const count = query(`
    SELECT count(*) FROM reservation r JOIN inquiry i ON r.inquiry_id=i.id
    JOIN owner o ON r.owner_id=o.id JOIN customer c ON r.customer_id=c.id
    WHERE o.link_token='${link}' AND c.phone='${phone}' AND r.status='CONFIRMED'
      AND i.status='BOOKED' AND i.phone_verified_at IS NOT NULL;
  `);
  assert.equal(count, "1");
  await page.reload();
  await click("내 문의");
  await click("기존 예약 조회");
  await page.getByLabel("휴대전화번호").fill(phone);
  attempt = otpCodes().length;
  await click("인증번호 받기");
  await otp.fill(await readLocalOtp(attempt));
  await click("인증번호 확인");
  await page.getByRole("button", { name: /· 확정/ }).click();
  await seen(address);
  await click("이전");
  const expired = query(`
    UPDATE auth_token SET created_at=now() - interval '20 minutes',
      expires_at=now() - interval '1 second', last_used_at=NULL
    WHERE scope='RESERVATION_LOOKUP' AND customer_phone='${phone}'
      AND owner_id=(SELECT id FROM owner WHERE link_token='${link}')
    RETURNING id;
  `).split("\n")[0];
  assert.match(expired, /^\d+$/);
  const [rejected] = await Promise.all([
    page.waitForResponse((res) =>
      res.url().startsWith(`${api}/api/v1/customer/reservations/`),
    ),
    page.getByRole("button", { name: /· 확정/ }).click(),
  ]);
  assert.equal(rejected.status(), 401);
  await seen("다시 인증해 주세요");
  await page.getByLabel("휴대전화번호").waitFor();
  assert.equal(await page.getByRole("button", { name: /· 확정/ }).count(), 0);
  assert.equal(await page.getByText(address, { exact: true }).count(), 0);
  const unverified = query(`
    INSERT INTO inquiry (owner_id, customer_id, status, handler_mode, symptom)
    SELECT i.owner_id, i.customer_id, 'COLLECTING', 'AI', '번호 미확인 검증용 문의'
    FROM inquiry i JOIN owner o ON i.owner_id=o.id
    WHERE o.link_token='${link}' AND i.status='BOOKED'
    RETURNING id;
  `)
    .split("\n")[0]
    .trim();
  assert.match(unverified, /^\d+$/);
  await page.reload();
  await click("내 문의");
  await click("기존 상담 이어가기");
  await page.getByLabel("휴대전화번호").fill(phone);
  attempt = otpCodes().length;
  await click("인증번호 받기");
  await otp.fill(await readLocalOtp(attempt));
  await click("인증번호 확인");
  await page.getByRole("button", { name: /온수가 나오지 않습니다/ }).waitFor();
  assert.equal(
    await page.getByRole("button", { name: /번호 미확인 검증용 문의/ }).count(),
    0,
  );
  await page.getByRole("button", { name: /온수가 나오지 않습니다/ }).click();
  await seen("테스트 수리 문의입니다");

  const participants = new Set();
  while (participants.size < 2) {
    const candidate = number();
    if (candidate !== phone && candidate !== ownerPhone)
      participants.add(candidate);
  }
  const contenders = [];
  for (const customerPhone of participants) {
    const tab = await isolatedPage();
    await prepareBooking(tab, customerPhone);
    const beforeOtp = otpCodes(customerPhone).length;
    await click("인증번호 받기", tab);
    await tab
      .getByLabel("문자 인증번호")
      .fill(await readLocalOtp(beforeOtp, customerPhone));
    await click("인증번호 확인", tab);
    contenders.push(tab);
  }
  function submitBooking(tab) {
    return Promise.all([
      tab.waitForResponse(bookingResponse),
      click("이 시간으로 예약 확정", tab),
    ]).then(([response]) => response);
  }
  const results = await Promise.all(contenders.map(submitBooking));
  assert.deepEqual(results.map((res) => res.status()).sort(), [201, 409]);
  const attempted = results.map((r) => r.request().postDataJSON().startAt);
  assert.equal(attempted[0], attempted[1]);
  const requestKeys = results.map(
    (r) => r.request().headers()["idempotency-key"],
  );
  assert.ok(requestKeys.every(Boolean));
  assert.notEqual(requestKeys[0], requestKeys[1]);
  const loser = results.findIndex((res) => res.status() === 409);
  const loserTab = contenders[loser];
  assert.equal((await results[loser].json()).code, "SLOT_UNAVAILABLE");
  await seen("방문 예약이 확정됐어요", contenders[1 - loser]);
  await seen("이 시간은 방금 예약됐어요", loserTab);
  const reservations = () =>
    query(`SELECT count(*) FROM reservation r JOIN owner o ON r.owner_id=o.id
    JOIN customer c ON r.customer_id=c.id WHERE o.link_token='${link}' AND r.status='CONFIRMED'
    AND c.phone IN (${[...participants].map((n) => `'${n}'`).join(",")});`);
  assert.equal(reservations(), "1");
  await click("다른 시간 선택", loserTab);
  await loserTab.getByRole("radio").first().check();
  await click("선택한 시간 확인", loserTab);
  const rescheduled = await submitBooking(loserTab);
  assert.equal(rescheduled.status(), 201);
  assert.notEqual(rescheduled.request().postDataJSON().startAt, attempted[0]);
  assert.notEqual(
    rescheduled.request().headers()["idempotency-key"],
    requestKeys[loser],
  );
  await seen("방문 예약이 확정됐어요", loserTab);
  assert.equal(reservations(), "2");

  const usedPhones = new Set([phone, ownerPhone, ...participants]);
  const freshPhone = () => {
    let next = number();
    while (usedPhones.has(next) || otpCodes(next).length) next = number();
    usedPhones.add(next);
    return next;
  };
  const before = freshPhone();
  const intermediate = freshPhone();
  const after = freshPhone();
  const changedTab = await isolatedPage();
  const saved = await prepareBooking(changedTab, before, ownerRoundTrip);
  const request = saved.request();
  const inquiryId = (await saved.json()).result.inquiryId;
  assert.ok(Number.isSafeInteger(inquiryId));
  const visitChanged = async (next) => {
    const auth = { Authorization: request.headers().authorization };
    const current = await fetch(request.url().replace(/\/visit-info$/, ""), {
      headers: auth,
    });
    assert.equal(current.status, 200);
    const latest = (await current.json()).result;
    const response = await fetch(request.url(), {
      method: "PUT",
      headers: {
        ...auth,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...request.postDataJSON(),
        version: latest.version,
        phone: next,
      }),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).result.phoneVerified, false);
  };
  await click("인증번호 받기", changedTab);
  const changedOtp = changedTab.getByLabel("문자 인증번호");
  await changedOtp.fill(await readLocalOtp(0, before));
  await visitChanged(intermediate);
  const [oldOtpResponse] = await Promise.all([
    changedTab.waitForResponse((res) =>
      /\/verifications\/\d+\/confirm$/.test(res.url()),
    ),
    click("인증번호 확인", changedTab),
  ]);
  assert.equal(
    (await oldOtpResponse.json()).code,
    "VERIFICATION_PURPOSE_MISMATCH",
  );
  await click("인증번호 받기", changedTab);
  assert.equal(
    await changedTab.getByLabel("휴대전화번호").inputValue(),
    `010-••••-${intermediate.slice(-4)}`,
  );
  await changedOtp.fill(await readLocalOtp(0, intermediate));
  await click("인증번호 확인", changedTab);
  await seen("인증 완료", changedTab);

  const recoveryTab = await isolatedPage();
  await recoveryTab.goto(`${base}/customer/${link}`);
  await click("내 문의", recoveryTab);
  await click("기존 상담 이어가기", recoveryTab);
  await recoveryTab.getByLabel("휴대전화번호").fill(intermediate);
  const recoveryOtpBefore = otpCodes(intermediate).length;
  await click("인증번호 받기", recoveryTab);
  await recoveryTab
    .getByLabel("문자 인증번호")
    .fill(await readLocalOtp(recoveryOtpBefore, intermediate));
  await click("인증번호 확인", recoveryTab);
  const oldInquiry = recoveryTab.getByRole("button", {
    name: /온수가 나오지 않습니다/,
  });
  await oldInquiry.waitFor();
  await visitChanged(after);
  const [unavailable] = await Promise.all([
    recoveryTab.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        res.url() ===
          `${api}/api/v1/customer/inquiries/${inquiryId}/access-token`,
    ),
    oldInquiry.click(),
  ]);
  assert.equal(unavailable.status(), 404);
  assert.equal((await unavailable.json()).code, "INQUIRY_NOT_FOUND");
  await recoveryTab
    .getByRole("alert")
    .filter({ hasText: "이 내역은 더 이상 열 수 없어요" })
    .waitFor();
  assert.equal(await oldInquiry.count(), 0);
  await click("목록 다시 불러오기", recoveryTab);
  await seen("조회할 수 있는 내역이 없어요", recoveryTab);
  assert.equal(await recoveryTab.getByLabel("휴대전화번호").count(), 0);
  const noBooking = await submitBooking(changedTab);
  assert.equal(noBooking.status(), 403);
  assert.equal((await noBooking.json()).code, "PHONE_NOT_VERIFIED");
  assert.equal(
    query(`SELECT count(*) FROM reservation WHERE inquiry_id=${inquiryId};`),
    "0",
  );
  await click("인증번호 받기", changedTab);
  assert.equal(
    await changedTab.getByLabel("휴대전화번호").inputValue(),
    `010-••••-${after.slice(-4)}`,
  );
  await changedOtp.fill(await readLocalOtp(0, after));
  await click("인증번호 확인", changedTab);
  const newBooking = await submitBooking(changedTab);
  assert.equal(newBooking.status(), 201);
  assert.equal(
    newBooking.request().postDataJSON().startAt,
    noBooking.request().postDataJSON().startAt,
  );
  await seen("방문 예약이 확정됐어요", changedTab);
  assert.equal(
    query(
      `SELECT c.phone FROM reservation r JOIN customer c ON c.id=r.customer_id WHERE r.inquiry_id=${inquiryId};`,
    ),
    after,
  );
  if (ownerRoundTrip) {
    const details = (await newBooking.json()).result;
    const id = Number(details.reservationId);
    assert.ok(Number.isSafeInteger(id) && id > 0);
    const originalStart = Date.parse(
      newBooking.request().postDataJSON().startAt,
    );
    const proposedDay = new Date(originalStart + 2 * 86_400_000 + 9 * 3_600_000)
      .toISOString()
      .slice(0, 10);
    const proposedTime = Date.parse(`${proposedDay}T14:00:00+09:00`);
    const savedReservation = () =>
      query(
        `SELECT status || '|' || EXTRACT(EPOCH FROM start_at)::bigint || '|' || address FROM reservation WHERE id=${id}`,
      );
    const beforeChange = `CONFIRMED|${originalStart / 1000}|${address}`;
    assert.equal(savedReservation(), beforeChange);
    await click("예약 상세·변경·취소", changedTab);
    await changedTab.getByText(String(id), { exact: true }).waitFor();
    await click("예약 변경 요청", changedTab);
    await changedTab.getByLabel("희망 날짜").fill(proposedDay);
    await changedTab.getByLabel("희망 시간대").fill("오후 2시");
    await changedTab.getByLabel("변경 사유 (선택)").fill("방문 시간 재조율");
    await changedTab
      .getByText("방문 주소도 변경할까요?", { exact: true })
      .click();
    await changedTab.getByLabel("변경할 방문주소 (선택)").fill("고양시청로 10");
    await click("주소 검색", changedTab);
    const changedAddress = "경기 고양시 덕양구 고양시청로 10";
    await click(`${changedAddress} 선택`, changedTab);
    await click("변경 요청 보내기", changedTab);
    await seen("시간 변경을 요청했어요", changedTab);
    assert.equal(savedReservation(), beforeChange);

    const owner = await isolatedPage();
    await owner.goto(`${base}/owner/login`);
    await owner.getByLabel("휴대전화번호", { exact: true }).fill(ownerPhone);
    await click("인증번호 받기", owner);
    await owner
      .getByLabel("문자 인증번호")
      .fill(await readLocalOtp(0, ownerPhone));
    await click("로그인", owner);
    await owner.waitForURL("**/owner");
    const ownerReservationUrl = `${api}/api/v1/owner/reservations/${id}`;
    const inspectOwnerVisit = async () => {
      const [reply] = await Promise.all([
        owner.waitForResponse(
          (r) =>
            r.url() === ownerReservationUrl && r.request().method() === "GET",
        ),
        owner.goto(`${base}/owner/visits/${id}`),
      ]);
      assert.equal(reply.status(), 200);
      return (await reply.json()).result;
    };
    const oldVisit = await inspectOwnerVisit();
    assert.equal(oldVisit.address, address);
    assert.equal(oldVisit.addressDetail, originalAddressDetail);
    assert.equal(oldVisit.accessNote, originalAccessNote);
    await owner.getByText(originalAddressDetail, { exact: false }).waitFor();
    await owner.getByText(originalAccessNote, { exact: true }).waitFor();
    await owner.goto(`${base}/owner/schedule`);
    await click("예약 변경 요청과 이력", owner);
    await seen("고객 변경 요청", owner);
    await seen("방문 시간 재조율", owner);
    await seen(changedAddress, owner);
    await click("새 시간 제안하기", owner);
    await owner.getByLabel("날짜", { exact: true }).fill(proposedDay);
    await owner.getByLabel("시작 시간", { exact: true }).fill("14:00");
    await owner
      .getByRole("checkbox", { name: /고객이 요청한 주소 반영/ })
      .check();
    await click("변경 시간 제안", owner);
    await seen("고객이 수락하기 전까지 기존 예약은 유지돼요", owner);
    assert.equal(savedReservation(), beforeChange);
    await click("예약 변경 요청과 이력", owner);
    await seen("고객 수락 대기", owner);
    await seen("수락 기한", owner);
    await click("제안 상태 다시 확인", changedTab);
    await seen("수락 기한", changedTab);
    await click("주소·시간 변경 수락", changedTab);
    await changedTab
      .locator("dd")
      .filter({ hasText: changedAddress })
      .waitFor();
    assert.equal(
      savedReservation(),
      `CONFIRMED|${proposedTime / 1000}|${changedAddress}`,
    );
    await click("변경 이력 새로고침", owner);
    await seen("변경 확정", owner);
    const updatedVisit = await inspectOwnerVisit();
    assert.equal(updatedVisit.reservationId, id);
    assert.equal(updatedVisit.address, changedAddress);
    assert.equal(updatedVisit.addressDetail, null);
    assert.equal(updatedVisit.accessNote, null);
    await owner.locator("dd").filter({ hasText: changedAddress }).waitFor();
    assert.equal(
      await owner.getByText(originalAddressDetail, { exact: false }).count(),
      0,
    );
    assert.equal(
      await owner.getByText(originalAccessNote, { exact: true }).count(),
      0,
    );
    await click("완료", changedTab);
    await click("내 예약", changedTab);
    await click("예약 취소", changedTab);
    await click("예약 취소하기", changedTab);
    await seen("예약이 취소됐어요.", changedTab);
    assert.match(savedReservation(), /^CANCELED\|/);
    console.log(
      "PASS: same local Spring reservation across request, proposal, acceptance and cancellation; old access notes are absent from the changed address detail.",
    );
  }
  if (stageSafety) {
    for (const staleRead of [false, true]) {
      const nextPhone = freshPhone();
      const tab = await isolatedPage();
      const stored = await prepareBooking(tab, nextPhone);
      const selectedInquiry = (await stored.json()).result.inquiryId;
      assert.ok(Number.isSafeInteger(selectedInquiry) && selectedInquiry > 0);
      const inquiryUrl = `${api}/api/v1/customer/inquiries/${selectedInquiry}`;
      const auth = { Authorization: stored.request().headers().authorization };
      await click("인증번호 받기", tab);
      await tab
        .getByLabel("문자 인증번호")
        .fill(await readLocalOtp(0, nextPhone));
      await click("인증번호 확인", tab);
      await seen("인증 완료", tab);

      async function signalSafety() {
        const response = await fetch(`${inquiryUrl}/messages`, {
          method: "POST",
          headers: { ...auth, "Content-Type": "application/json" },
          body: JSON.stringify({
            clientMsgId: crypto.randomUUID(),
            content: "가스 냄새 신고 (격리 검증) #fake-safety",
          }),
        });
        assert.equal(response.status, 201);
        const state = () =>
          query(
            `SELECT status || '|' || safety_flag::text FROM inquiry WHERE id=${selectedInquiry}`,
          );
        for (let attempt = 0; attempt < 24; attempt++) {
          if (state() === "OWNER_CHECK|true") return;
          await setTimeout(250);
        }
        assert.fail("안전 이관이 저장되지 않았어요.");
      }

      if (staleRead) {
        await tab.route(
          inquiryUrl,
          async (route) => {
            if (route.request().method() !== "GET") return route.fallback();
            const latest = await route.fetch();
            assert.equal(latest.status(), 200);
            assert.equal((await latest.json()).result.status, "SCHEDULING");
            await signalSafety();
            await route.fulfill({ response: latest });
          },
          { times: 1 },
        );
        const rejected = await submitBooking(tab);
        assert.equal(rejected.status(), 409);
        assert.equal((await rejected.json()).code, "OWNER_HANDLING");
      } else {
        await signalSafety();
        let writes = 0;
        tab.on("request", (request) => {
          if (
            request.url() === `${inquiryUrl}/reservations` &&
            request.method() === "POST"
          )
            writes++;
        });
        await click("이 시간으로 예약 확정", tab);
        await seen("사장님이 직접 확인 중인 문의예요", tab);
        assert.equal(writes, 0);
      }
      await seen("자동 예약은 확정되지 않았어요", tab);
      assert.equal(
        query(
          `SELECT count(*) FROM reservation WHERE inquiry_id=${selectedInquiry}`,
        ),
        "0",
      );
    }
    console.log(
      "PASS: safety before the final read stops the frontend; safety after the read stops the backend; no booking is written in either case.",
    );
  }
  console.log(
    "PASS: local Spring/PostgreSQL reservation replay after recorded SMS failure, expired lookup, concurrent same-slot handling, rejected old OTP/recovery after number change, and booking the same time with the new number.",
  );
} finally {
  await browser.close();
}
