// 오류코드 창의 '덕구 매뉴얼 안내 (참고)' - AI가 보낸 오류코드 해석을 고르는 규칙
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  errorCodeKey,
  mapDetail,
  pickAiManualGuide,
} from "../src/lib/owner-inquiries/live-mapper.ts";

const guide = (code, model = "NCB353") => ({
  kind: "ERROR_CODE_TABLE",
  text: `설명서를 보면 ${code} 표시는 '불착화' 오류예요.\n불꽃 감지부 이상으로 점화가 되지 않는 증상입니다.`,
  reference: {
    model,
    sources: "NCB353_user_manual_REV02_231129.pdf p.28",
  },
});

test("오류코드 표기가 달라도 같은 코드로 본다 (AI 표와 같은 규칙)", () => {
  for (const code of ["03", "E003", "E0 03", "e3", "Er 03"]) {
    assert.equal(errorCodeKey(code), "3", code);
  }
  assert.equal(errorCodeKey("A5"), "A5");
});

test("지금 오류코드와 본체 모델에 맞는 안내만 고른다", () => {
  const picked = pickAiManualGuide([guide("E0 03")], "03", "NCB353-18K");
  assert.equal(picked?.model, "NCB353");
  assert.match(picked?.text ?? "", /불착화/);
  assert.equal(picked?.sources, "NCB353_user_manual_REV02_231129.pdf p.28");

  // 사장님이 오류코드나 본체 모델을 고쳐 달라졌으면 보여 주지 않는다
  assert.equal(pickAiManualGuide([guide("03")], "16", "NCB353"), undefined);
  assert.equal(pickAiManualGuide([guide("03")], "03", "L20-27HFN"), undefined);
  // 본체 모델이 아직 없으면 코드만 맞아도 보여 준다
  assert.ok(pickAiManualGuide([guide("03")], "03", null));
});

test("오류코드 표가 아닌 해석이나 이상한 값은 무시한다", () => {
  assert.equal(pickAiManualGuide(undefined, "03"), undefined);
  assert.equal(pickAiManualGuide("x", "03"), undefined);
  assert.equal(
    pickAiManualGuide(
      [
        { kind: "MANUAL", text: "설명서를 보면 03 표시는", reference: {} },
        null,
      ],
      "03",
    ),
    undefined,
  );
});

test("공식 설명이 없을 때만 오류코드 항목에 덕구 안내를 붙인다", () => {
  const field = (fieldKey, value) => ({
    fieldKey,
    value,
    status: "CONFIRMED",
    source: "PHOTO",
    unconfirmedReason: null,
    required: false,
    messageId: null,
    photoId: null,
    history: [],
  });
  const base = {
    inquiryId: 7,
    status: "OWNER_CHECK",
    handlerMode: "OWNER",
    safetyFlag: false,
    version: 1,
    visitInfo: null,
    fields: [
      field("manufacturer", "경동나비엔"),
      field("model", "NCB353-18K"),
      field("controller_model", "NR-40S"),
      field("error_code", "03"),
    ],
    aiSummary: {
      summary: null,
      decidedAt: null,
      interpretations: [guide("E0 03")],
    },
    photos: [],
    reservation: null,
    createdAt: "2026-12-17T10:00:00+09:00",
  };
  const errorField = (detail) =>
    mapDetail(detail, []).summary.find((f) => f.key === "errorCode");

  assert.match(errorField(base).aiManualGuide?.text ?? "", /불착화/);

  const official = errorField({
    ...base,
    officialErrorCode: {
      status: "MATCHED",
      title: "불착화",
      description: null,
      manual: {
        productName: "p",
        documentName: "d",
        documentVersion: "v",
        page: 1,
        sourceUrl: "https://example.com",
      },
    },
  });
  assert.equal(official.officialErrorCode?.status, "MATCHED");
  assert.equal(official.aiManualGuide, undefined);
});

test("사장님 화면에서는 '사장님께 문의하세요' 줄을 빼고 조치 제목을 바꾼다", async () => {
  const { ownerGuideLines } =
    await import("../src/lib/owner-inquiries/live-mapper.ts");
  assert.deepEqual(
    ownerGuideLines(
      "설명서를 보면 03 표시는 '불착화' 오류예요.\n먼저 이렇게 해 보세요.\n- 가스 밸브를 확인해 주세요.\n- 보일러가 계속 가동되지 않을 경우 사장님께 문의하세요.\n사장님께 문의하세요.",
    ),
    [
      "설명서를 보면 03 표시는 '불착화' 오류예요.",
      "고객에게 안내한 조치",
      "- 가스 밸브를 확인해 주세요.",
    ],
  );
});

test("최근 분석에 해석이 없으면 덕구가 보낸 대화에서 안내를 찾는다", async () => {
  const { pickAiManualGuideFromMessages } =
    await import("../src/lib/owner-inquiries/live-mapper.ts");
  const msg = (messageId, sender, content) => ({
    messageId,
    sender,
    content,
    photoIds: [],
    createdAt: "2026-12-17T10:00:00+09:00",
  });
  const messages = [
    msg(1, "CUSTOMER", "난방이 안돼요"),
    msg(
      2,
      "AI",
      "설명서를 보면 E0 03 표시는 '불착화' 오류예요.\n불꽃 감지부 이상입니다.\n\n방문을 원하시면 주소를 알려 주세요.",
    ),
    msg(3, "CUSTOMER", "경기 고양시예요"),
    msg(4, "AI", "주소를 확인했어요."),
  ];
  const picked = pickAiManualGuideFromMessages(messages, "03");
  assert.equal(
    picked?.text,
    "설명서를 보면 E0 03 표시는 '불착화' 오류예요.\n불꽃 감지부 이상입니다.",
  );
  assert.equal(picked?.sources, "");
  // 코드가 다르면 쓰지 않는다
  assert.equal(pickAiManualGuideFromMessages(messages, "16"), undefined);
  // 고객이 같은 문장을 써도 덕구 메시지가 아니면 쓰지 않는다
  assert.equal(
    pickAiManualGuideFromMessages(
      [msg(1, "CUSTOMER", "설명서를 보면 03 표시는 뭐예요?")],
      "03",
    ),
    undefined,
  );
});
