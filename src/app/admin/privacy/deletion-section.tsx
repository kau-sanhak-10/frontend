"use client";

// 개인정보 삭제 (O-09 · 명세 4.8)
// 1) 문의 번호·근거·참조 값을 적고 2) 무엇이 지워지고 남는지 확인한 뒤 3) 지웁니다.
// 하나라도 지울 수 없으면 서버가 아무것도 지우지 않으므로, 그 이유를 문의별로 보여 줍니다.
import { useId, useState } from "react";
import admin from "../_components/admin.module.css";
import auth from "../../owner/_components/owner-auth.module.css";
import { ADMIN_ERROR_MESSAGE } from "@/lib/admin/rules";
import {
  BASIS_LABEL,
  KEPT_LABEL,
  PRIVACY_ERROR_MESSAGE,
  deleteReasonText,
  parseInquiryIds,
  referenceError,
  type DeletionBasis,
  type DeletionResult,
  type FailedInquiry,
  type PrivacyErrorCode,
} from "@/lib/admin/privacy";
import type { AdminSession } from "@/lib/admin/session";
import { deletePrivacy } from "@/lib/admin/source";

type Draft = { ids: string[]; basis: DeletionBasis; reference: string };

const errorText = (code: PrivacyErrorCode) =>
  PRIVACY_ERROR_MESSAGE[code] ??
  ADMIN_ERROR_MESSAGE[code as keyof typeof ADMIN_ERROR_MESSAGE] ??
  "처리하지 못했어요. 바뀐 것은 없어요. 다시 시도해 주세요.";

export function DeletionSection({ session }: { session: AdminSession }) {
  const uid = useId();
  const [idsText, setIdsText] = useState("");
  const [basis, setBasis] = useState<DeletionBasis | "">("");
  const [reference, setReference] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<{
    text: string;
    reasons: FailedInquiry[];
  } | null>(null);
  const [result, setResult] = useState<DeletionResult | null>(null);

  const refError = referenceError(reference.trim());

  function review(e: React.FormEvent) {
    e.preventDefault();
    setFail(null);
    setResult(null);
    const parsed = parseInquiryIds(idsText);
    if (!parsed.ok) return setFormError(parsed.error);
    if (!basis) return setFormError("삭제 근거를 골라 주세요.");
    if (refError) return setFormError(refError);
    setFormError(null);
    setAgreed(false);
    setDraft({ ids: parsed.ids, basis, reference: reference.trim() });
  }

  async function run() {
    if (!draft || !agreed || busy) return;
    setBusy(true);
    setFail(null);
    const res = await deletePrivacy(session, {
      inquiryIds: draft.ids,
      basis: draft.basis,
      reference: draft.reference || undefined,
    });
    setBusy(false);
    if (res.ok) {
      setResult(res.data);
      setDraft(null);
      setIdsText("");
      setReference("");
      setBasis("");
      return;
    }
    // 다시 지우려면 내용을 확인하고 한 번 더 동의해야 해요.
    setAgreed(false);
    setFail({ text: errorText(res.code), reasons: res.reasons ?? [] });
  }

  return (
    <section className={auth.section} aria-labelledby={`${uid}-t`}>
      <h2 id={`${uid}-t`} className={auth.sectionTitle}>
        개인정보 삭제
      </h2>
      <p className={auth.info}>
        문의 단위로 대화·사진·접수 항목을 지워요. 예약 기록과 동의 기록은 법적
        보관을 위해 남아요. 지운 내용은 되돌릴 수 없어요.
      </p>

      {draft === null ? (
        <form className={auth.form} onSubmit={review} noValidate>
          <div className={auth.field}>
            <label className={auth.label} htmlFor={`${uid}-ids`}>
              문의 번호
            </label>
            <textarea
              id={`${uid}-ids`}
              className={admin.textarea}
              rows={2}
              placeholder="예: 101, 102"
              value={idsText}
              onChange={(e) => setIdsText(e.target.value)}
            />
            <p className={auth.hint}>
              쉼표나 띄어쓰기로 나눠 한 번에 50건까지 적을 수 있어요.
            </p>
          </div>

          <fieldset className={`${auth.field} ${admin.plainFieldset}`}>
            <legend className={auth.label}>삭제 근거</legend>
            {(Object.keys(BASIS_LABEL) as DeletionBasis[]).map((b) => (
              <label key={b} className={admin.checkRow}>
                <input
                  type="radio"
                  name={`${uid}-basis`}
                  value={b}
                  checked={basis === b}
                  onChange={() => setBasis(b)}
                />
                {BASIS_LABEL[b]}
              </label>
            ))}
          </fieldset>

          <div className={auth.field}>
            <label className={auth.label} htmlFor={`${uid}-ref`}>
              요청 기록 번호 (선택)
            </label>
            <input
              id={`${uid}-ref`}
              className={auth.input}
              placeholder="예: REQ-20261207-01"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              aria-invalid={refError ? true : undefined}
            />
            <p className={refError ? auth.error : auth.hint}>
              {refError ??
                "기록에 남는 값이라 이름·전화번호는 넣지 말고 영문·숫자로 적어 주세요."}
            </p>
          </div>

          {formError && (
            <p className={auth.error} role="alert">
              {formError}
            </p>
          )}
          <button
            type="submit"
            className={`${auth.button} ${auth.secondary} ${auth.full}`}
          >
            삭제 내용 확인
          </button>
        </form>
      ) : (
        <div className={admin.panel} role="group" aria-label="삭제 전 확인">
          <p className={auth.cardValue}>
            문의 {draft.ids.length}건을 지울까요?
          </p>
          <ul className={admin.steps}>
            <li>문의 번호: {draft.ids.join(", ")}</li>
            <li>근거: {BASIS_LABEL[draft.basis]}</li>
            {draft.reference && <li>요청 기록 번호: {draft.reference}</li>}
            <li>지우는 것: 대화 내용, 사진, 접수 항목</li>
            <li>
              남기는 것: 예약 기록과 그 고객 정보, 동의 기록 (다른 문의나 예약이
              있는 고객은 이름·번호도 남아요)
            </li>
            <li>하나라도 지울 수 없으면 아무것도 지우지 않아요.</li>
          </ul>
          <label className={admin.checkRow}>
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
            />
            지운 내용은 되돌릴 수 없다는 것을 확인했어요.
          </label>
          <button
            type="button"
            className={`${auth.button} ${auth.primary} ${auth.full}`}
            onClick={() => void run()}
            disabled={!agreed || busy}
            aria-busy={busy || undefined}
          >
            {busy ? "지우는 중…" : `문의 ${draft.ids.length}건 지우기`}
          </button>
          <button
            type="button"
            className={`${auth.button} ${auth.secondary} ${auth.full}`}
            onClick={() => setDraft(null)}
            disabled={busy}
          >
            고치기
          </button>
        </div>
      )}

      {fail && (
        <div className={admin.failBox} role="alert">
          <p>{fail.text}</p>
          {fail.reasons.length > 0 && (
            <ul>
              {fail.reasons.map((r) => (
                <li key={r.inquiryId}>
                  문의 {r.inquiryId}: {deleteReasonText(r.reason)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {result && <DeletionReport result={result} />}
    </section>
  );
}

function DeletionReport({ result }: { result: DeletionResult }) {
  return (
    <div aria-live="polite">
      {result.deleted.length > 0 && (
        <div className={admin.okBox}>
          <p>문의 {result.deleted.length}건을 지웠어요.</p>
          <ul>
            {result.deleted.map((d) => (
              <li key={d.inquiryId}>
                문의 {d.inquiryId}: 대화 {d.messages}개 · 사진 {d.photos}장 ·
                접수 항목 {d.fields}개
                {d.customerDeleted ? " · 고객 이름·번호" : ""} 삭제
                {d.kept.length > 0 &&
                  ` (남김: ${d.kept.map((k) => KEPT_LABEL[k]).join(", ")})`}
              </li>
            ))}
          </ul>
        </div>
      )}
      {result.failed.length > 0 && (
        <div className={admin.failBox}>
          <p>
            문의 {result.failed.length}건은 지우지 못했어요. 이 문의들은 그대로
            남아 있어요.
          </p>
          <ul>
            {result.failed.map((f) => (
              <li key={f.inquiryId}>
                문의 {f.inquiryId}: {deleteReasonText(f.reason)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
