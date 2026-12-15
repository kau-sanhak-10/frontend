import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE_PATH
    ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href
    : "playwright"
);
const base = process.env.PREVIEW_BASE_URL ?? "http://127.0.0.1:35115";
const api = process.env.PREVIEW_API_URL ?? "http://127.0.0.1:35116";
assert.equal(new URL(api).hostname, "127.0.0.1");
const browser = await chromium.launch({
  headless: true,
  channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    const decode = window.createImageBitmap.bind(window);
    window.createImageBitmap = async (...args) => {
      if (!window.finishPhotoRead)
        await new Promise((resolve) => {
          window.finishPhotoRead = resolve;
        });
      return decode(...args);
    };
  });
  const image = "public/owner/examples/boiler-example.png";
  const storage = "https://test.s3.amazonaws.com/review";
  let photoWrites = 0,
    ownerMessages = 0;
  await page.route(storage, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ path: image, contentType: "image/png" })
      : route.fulfill({
          status: 200,
          headers: {
            "access-control-allow-origin": base,
            "access-control-allow-methods": "PUT, OPTIONS",
            "access-control-allow-headers": "content-type",
          },
        }),
  );
  let creates = 0,
    writes = 0,
    fieldWrites = 0,
    version = 3;
  let categoryFailure = true;
  let phoneFailure = true,
    versionFailure = true,
    ownerLocked = false,
    noCoordinates = false;
  let visit = {
    name: "테스트 고객",
    phone: "01000000000",
    address: "테스트 방문 주소",
    addressDetail: "101호",
    lat: 37.5,
    lng: 127,
    accessNote: "",
    workCategory: "REPAIR",
  };
  let fields = [
    {
      fieldKey: "symptom",
      value: "온수가 안 나와요",
      source: "CUSTOMER",
      status: "CONFIRMED",
    },
  ];
  await page.route(`${api}/**`, async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const headers = {
      "access-control-allow-origin": base,
      "access-control-allow-methods": "GET, POST, PUT, PATCH, OPTIONS",
      "access-control-allow-headers": "authorization, content-type",
    };
    if (request.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    const reply = (result, status = 200, code = "OK") =>
      route.fulfill({
        status,
        headers,
        json: { success: status < 400, code, message: "", result },
      });
    if (pathname.includes("/public/intake/") && request.method() === "GET")
      return reply({
        businessName: "테스트 보일러",
        contactPhone: "020000000",
        customerNotice: "",
        serviceDescription: "",
        workCategories: ["REPAIR"],
        intakeAvailable: true,
        termsVersion: "test-v1",
      });
    if (pathname.endsWith("/inquiries")) {
      creates++;
      assert.deepEqual(request.postDataJSON().consents, [
        { type: "PRIVACY_REQUIRED", termsVersion: "test-v1" },
        { type: "PHOTO", termsVersion: "test-v1" },
      ]);
      return reply(
        {
          inquiryId: 10,
          inquiryToken: "inq_private",
          expiresAt: new Date(Date.now() + 3600000).toISOString(),
        },
        201,
      );
    }
    assert.equal(request.headers().authorization, "Bearer inq_private");
    if (pathname.endsWith("/photos")) {
      const expiresAt = new Date(Date.now() + 600000).toISOString();
      if (request.method() === "GET")
        return reply({
          photos: new URL(request.url()).searchParams
            .get("ids")
            .split(",")
            .map((id) => ({ photoId: Number(id), url: storage, expiresAt })),
        });
      photoWrites++;
      return reply(
        {
          photoId: 16 + photoWrites,
          uploadUrl: storage,
          method: "PUT",
          headers: {},
          expiresAt,
        },
        201,
      );
    }
    if (pathname.endsWith("/photos/" + (16 + photoWrites) + "/complete"))
      return reply({ photoId: 16 + photoWrites, uploadStatus: "DONE" });
    if (pathname.endsWith("/messages/owner-photos")) {
      const body = request.postDataJSON();
      assert.deepEqual(body.photoIds, [17 + ownerMessages]);
      assert.equal(body.content, null);
      ownerMessages++;
      return reply(
        {
          messageId: 2 + ownerMessages,
          deliveryStatus: "SENT",
          aiStatus: "NONE",
        },
        201,
      );
    }
    if (pathname.endsWith("/messages"))
      return request.method() === "POST"
        ? reply({ messageId: 2, deliveryStatus: "SENT", aiStatus: "NONE" }, 201)
        : reply({ messages: [], hasMore: false });
    if (pathname.endsWith("/fields")) {
      if (request.method() === "PATCH") {
        fieldWrites++;
        const body = request.postDataJSON();
        assert.equal(body.version, version);
        assert.deepEqual(body.fields, [
          { fieldKey: "symptom", value: "온수가 차갑고 난방도 안 돼요" },
          { fieldKey: "controller_model", value: "NR-40" },
          { fieldKey: "error_code", value: "03" },
        ]);
        fields = body.fields.map((f) => ({
          ...f,
          status: "CONFIRMED",
          source: "CUSTOMER",
        }));
        version++;
      }
      return reply({ version, fields });
    }
    if (pathname.endsWith("/visit-info")) {
      writes++;
      const body = request.postDataJSON();
      assert.equal(body.version, version);
      if (ownerLocked) return reply(null, 409, "VISIT_INFO_OWNER_CONFIRMED");
      if (phoneFailure) {
        phoneFailure = false;
        return reply(
          [
            {
              field: "phone",
              reason: "휴대전화 번호 형식을 다시 확인해 주세요.",
            },
          ],
          400,
          "INVALID_INPUT",
        );
      }
      if (categoryFailure) {
        categoryFailure = false;
        return reply(
          [
            {
              field: "workCategory",
              reason: "이 업체가 현재 제공하지 않는 작업이에요.",
            },
          ],
          400,
          "INVALID_INPUT",
        );
      }
      if (versionFailure) {
        versionFailure = false;
        visit = { ...visit, accessNote: "사장님이 추가한 최신 안내" };
        version++;
        return reply(
          { currentVersion: version },
          409,
          "INQUIRY_VERSION_CONFLICT",
        );
      }
      visit = { ...visit, ...body };
      version++;
    }
    return reply({
      inquiryId: 10,
      version,
      visitInfo: noCoordinates ? { ...visit, lat: null, lng: null } : visit,
      status: "COLLECTING",
    });
  });
  await page.goto(`${base}/customer/${"a".repeat(43)}`);
  await page
    .getByRole("button", { name: "수집 항목·이용 목적·보관 기간 보기" })
    .click();
  await page.getByRole("button", { name: "내용 확인 · 돌아가기" }).click();
  await page.getByRole("checkbox", { name: /사진 수집·분석 동의/ }).check();
  await page.getByLabel("개인정보 수집·이용 동의 (필수)").check();
  await page
    .getByRole("button", { name: "동의하고 문의 시작", exact: true })
    .dblclick();
  await page
    .getByRole("textbox", { name: "메시지", exact: true })
    .fill("온수가 안 나와요");
  await page
    .getByRole("button", { name: "메시지 보내기", exact: true })
    .click();
  const continueIntake = page.getByRole("button", {
    name: "접수",
    exact: true,
  });
  async function openVisit() {
    await continueIntake.click();
    await page.getByRole("button", { name: "접수로 이동" }).click();
  }
  await continueIntake.waitFor({ state: "visible" });
  await page
    .getByLabel("사진 파일 선택", { exact: true })
    .setInputFiles("public/owner/examples/boiler-example.png");
  await page.waitForFunction(
    () => typeof window.finishPhotoRead === "function",
  );
  assert.equal(await continueIntake.isDisabled(), true);
  await page.evaluate(() => window.finishPhotoRead());
  await page
    .getByRole("button", { name: "boiler-example.png 첨부 취소", exact: true })
    .click();
  await openVisit();
  await page.getByRole("button", { name: "추가·수정", exact: true }).click();
  await page
    .getByLabel("증상", { exact: true })
    .fill("온수가 차갑고 난방도 안 돼요");
  await page.getByLabel("조절기 모델명", { exact: true }).fill("NR-40");
  await page.getByLabel("오류코드", { exact: true }).fill("03");
  const attachPhoto = page.getByLabel("사장님께 보낼 사진 선택");
  await attachPhoto.setInputFiles(image);
  await page.getByRole("button", { name: /첨부 취소/ }).waitFor();
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await page.getByText("수정한 내용을 반영했어요.", { exact: true }).waitFor();
  await page.getByText("NR-40", { exact: true }).waitFor();
  assert.equal(fieldWrites, 1);
  const editInfo = page.getByRole("button", { name: "추가·수정", exact: true });
  const sentPhotos = page.getByRole("img", { name: "상담에 보낸 사진" });
  await sentPhotos.first().waitFor();
  await editInfo.click();
  await page.getByText(/사장님께만 전달해요/).waitFor();
  await attachPhoto.setInputFiles(image);
  await page.getByRole("button", { name: /첨부 취소/ }).waitFor();
  await page.getByRole("button", { name: "취소", exact: true }).click();
  assert.deepEqual([photoWrites, ownerMessages], [1, 1]);
  await editInfo.click();
  await attachPhoto.setInputFiles(image);
  await page.getByRole("button", { name: /첨부 취소/ }).waitFor();
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await sentPhotos.nth(1).waitFor();
  assert.deepEqual([photoWrites, ownerMessages, fieldWrites], [2, 2, 1]);
  // Field edits changed the inquiry version; load fresh visit snapshot by reopening.
  await page
    .getByRole("button", { name: "상담으로 돌아가기", exact: true })
    .click();
  await openVisit();
  await page
    .getByRole("button", { name: "방문 정보 수정", exact: true })
    .click();
  const phone = page.getByLabel("휴대전화", { exact: true });
  await phone.fill("010-0000-0000");
  const name = page.getByLabel("이름", { exact: true });
  await name.fill("새 테스트 이름");
  assert.ok(await page.getByLabel("방문 주소", { exact: true }).isEditable());
  const save = page.getByRole("button", {
    name: "접수 내용 확인",
    exact: true,
  });
  await save.click();
  await page
    .getByText("휴대전화 번호 형식을 다시 확인해 주세요.", { exact: true })
    .waitFor();
  assert.equal(await name.inputValue(), "새 테스트 이름");
  assert.equal(await phone.inputValue(), "010-0000-0000");
  assert.equal(await save.isDisabled(), true);
  await phone.fill("010-0000-000");
  await phone.fill("010-0000-0000");
  await save.click();
  await page
    .getByText("이 업체가 현재 제공하지 않는 작업이에요.", { exact: true })
    .waitFor();
  assert.equal(
    await page
      .getByLabel("작업 유형", { exact: false })
      .getAttribute("aria-invalid"),
    "true",
  );
  await mkdir(".impeccable/review", { recursive: true });
  await page.screenshot({
    path: ".impeccable/review/visit-work-error.png",
    fullPage: true,
  });
  await page.getByLabel("작업 유형", { exact: false }).selectOption("REPAIR");
  assert.equal(
    await page
      .getByLabel("작업 유형", { exact: false })
      .getAttribute("aria-invalid"),
    "false",
  );
  await save.click();
  await page.getByText(/접수 내용이 바뀌었어요/).waitFor();
  assert.equal(await page.getByText(/최신 방문정보:/).count(), 0);
  assert.equal(await name.inputValue(), "새 테스트 이름");
  await mkdir(".impeccable/review", { recursive: true });
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    if (width !== 320)
      await page.screenshot({
        path: `.impeccable/review/visit-${width}.png`,
        fullPage: true,
      });
  }
  await save.click();
  await page.getByText(/다른 곳에서 방문 정보가 변경됐어요/).waitFor();
  assert.equal(writes, 3);
  await page
    .getByRole("button", {
      name: "저장된 정보 불러오기",
      exact: true,
    })
    .click();
  await name.fill("새 테스트 이름");
  await save.click();
  await page.getByRole("region", { name: "방문 정보" }).waitFor();
  const savedVisit = page.getByRole("region", { name: "방문 정보" });
  await savedVisit.getByText("새 테스트 이름 · 010-••••-0000").waitFor();
  await page.screenshot({
    path: ".impeccable/review/figma-c05-intake-review.png",
  });
  assert.equal(
    await savedVisit.getByText("01000000000", { exact: true }).count(),
    0,
  );
  assert.equal(writes, 4);
  assert.equal(visit.name, "새 테스트 이름");
  assert.equal(visit.phone, "01000000000");
  assert.equal(creates, 1);
  assert.equal(visit.accessNote, "사장님이 추가한 최신 안내");
  // Returning to the form reuses the saved value, not a seeded example.
  await page
    .getByRole("button", { name: "방문 정보 수정", exact: true })
    .click();
  assert.equal(await name.inputValue(), "새 테스트 이름");
  ownerLocked = true;
  await name.fill("보존할 이름");
  await save.click();
  await page.getByText(/사장님이 확인한 방문정보예요/).waitFor();
  assert.equal(await name.inputValue(), "보존할 이름");
  assert.equal(visit.name, "새 테스트 이름");
  await page.getByRole("button", { name: "이전 화면", exact: true }).click();
  await page
    .getByRole("button", { name: "상담으로 돌아가기", exact: true })
    .click();
  ownerLocked = false;
  visit = { ...visit, accessNote: "사장님이 바꾼 출입 안내" };
  version++;
  await openVisit();
  await page
    .getByRole("button", { name: "방문 정보 수정", exact: true })
    .click();
  assert.equal(await page.getByText(/최신 방문정보:/).count(), 0);
  assert.equal(await name.inputValue(), "보존할 이름");
  await save.click();
  await page.getByText(/다른 곳에서 방문 정보가 변경됐어요/).waitFor();
  assert.equal(writes, 5);
  assert.equal(visit.accessNote, "사장님이 바꾼 출입 안내");
  await page.screenshot({
    path: ".impeccable/review/visit-retained-draft-conflict.png",
    fullPage: true,
  });
  await page
    .getByRole("button", {
      name: "저장된 정보 불러오기",
      exact: true,
    })
    .click();
  await name.fill("주소 변경 전 이름");
  await save.click();
  await page.getByRole("region", { name: "방문 정보" }).waitFor();
  assert.equal(writes, 6);
  assert.equal(visit.accessNote, "사장님이 바꾼 출입 안내");
  await page
    .getByRole("button", { name: "방문 정보 수정", exact: true })
    .click();
  await name.fill("수정 중이던 이름");
  await page.getByRole("button", { name: "이전 화면", exact: true }).click();
  await page
    .getByRole("button", { name: "상담으로 돌아가기", exact: true })
    .click();
  visit = {
    ...visit,
    address: "사장님이 바꾼 주소",
    lat: 37.6,
    accessNote: "사장님이 바꾼 출입 안내",
  };
  version++;
  await openVisit();
  await page
    .getByRole("button", { name: "방문 정보 수정", exact: true })
    .click();
  assert.equal(await page.getByText(/최신 방문정보:/).count(), 0);
  assert.equal(await name.inputValue(), "수정 중이던 이름");
  await save.click();
  await page.getByText(/다른 곳에서 방문 정보가 변경됐어요/).waitFor();
  assert.equal(writes, 6);
  assert.equal(visit.accessNote, "사장님이 바꾼 출입 안내");
  await page
    .getByRole("button", {
      name: "저장된 정보 불러오기",
      exact: true,
    })
    .click();
  assert.equal(
    await page.getByLabel("방문 주소", { exact: true }).inputValue(),
    visit.address,
  );
  await name.fill("최신 정보 확인한 이름");
  await save.click();
  await page.getByRole("region", { name: "방문 정보" }).waitFor();
  assert.equal(writes, 7);
  assert.equal(visit.accessNote, "사장님이 바꾼 출입 안내");
  await page
    .getByRole("button", { name: "상담으로 돌아가기", exact: true })
    .click();
  noCoordinates = true;
  version++;
  await openVisit();
  await page
    .getByRole("button", { name: "방문 정보 수정", exact: true })
    .click();
  await page.getByRole("button", { name: "주소 검색", exact: true }).waitFor();
  assert.equal(
    await page.getByRole("button", { name: "저장된 정보 불러오기" }).count(),
    0,
  );
  await save.click();
  await page
    .getByText("주소 검색 결과에서 방문 주소를 선택해 주세요.", { exact: true })
    .waitFor();
  assert.equal(writes, 7);
  assert.deepEqual(errors, []);
  console.log(
    "PASS: normal intake, one create, photo-picking navigation guard, field/phone validation, retained-draft version/address conflict without overwrite, explicit latest-data acceptance, owner guard, no invented coordinates, 3 widths",
  );
} finally {
  await browser.close();
}
