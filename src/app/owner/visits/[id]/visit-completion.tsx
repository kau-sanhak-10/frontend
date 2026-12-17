"use client";

// 작업 완료·완료 정정 (B-25)
// - 확인창을 거쳐 완료합니다. 같은 예약을 여러 번 완료해도 한 번만 기록됩니다.
// - 취소·확정 대기 예약은 완료할 수 없습니다.
// - 완료 정정은 사유를 꼭 받고 예약 확정으로 되돌립니다. 예약 취소가 아닙니다.
// - 예약 완료는 고객 문의 처리 상태와 따로 기록합니다.
import { useRef, useState } from "react";
import auth from "../../_components/owner-auth.module.css";
import styles from "../../_components/owner-inquiries.module.css";
import work from "../../_components/owner-work.module.css";
import { formatMonthDay, formatClock } from "@/lib/owner-inquiries/format";
import {
  MAX_REASON_LENGTH,
  VISIT_STATUS_LABEL,
  reasonError,
  visitActionsOf,
} from "@/lib/owner-work/rules";
import {
  finishVisit,
  undoCompletion,
  type WorkSource,
} from "@/lib/owner-work/source";
import type { Visit, WorkSaveResult } from "@/lib/owner-work/types";

const FAIL_MESSAGE: Record<string, string> = {
  SAVE_FAILED: "처리하지 못했어요. 예약 상태는 그대로예요. 다시 시도해 주세요.",
  CONFLICT:
    "다른 곳에서 예약이 먼저 바뀌었어요. 화면을 새로고침해서 최신 상태를 확인해 주세요.",
  NOT_ALLOWED: "지금 예약 상태에서는 할 수 없어요.",
  INVALID: "정정 사유를 확인해 주세요.",
  NOT_FOUND: "예약을 찾을 수 없어요.",
  NOT_STARTED: "방문 시작 시각이 지난 뒤에 완료할 수 있어요.",
};

const BY_LABEL = { CUSTOMER: "고객", OWNER: "사장님", SYSTEM: "자동" };

export function VisitCompletion({
  source,
  visit,
  onChanged,
}: {
  source: WorkSource;
  visit: Visit;
  onChanged: (visit: Visit) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    tone: "ok" | "fail";
    text: string;
  } | null>(null);
  const [reason, setReason] = useState("");
  const actions = visitActionsOf(visit);
  const reasonInvalid = reasonError(reason);

  async function run(
    action: () => Promise<WorkSaveResult<Visit>>,
    okText: string,
  ) {
    setBusy(true);
    setMessage(null);
    const res = await action();
    setBusy(false);
    if (!res.ok) {
      setMessage({ tone: "fail", text: FAIL_MESSAGE[res.code] });
      return;
    }
    dialog.current?.close();
    setMessage({ tone: "ok", text: okText });
    onChanged(res.data);
  }

  return (
    <>
      {visit.history.length > 0 ? (
        <details>
          <summary className={auth.hint}>상태 변경 이력</summary>
          <ol className={work.historyList}>
            {visit.history.map((h, i) => (
              <li key={i}>
                {formatMonthDay(h.at)} {formatClock(h.at)} ·{" "}
                {h.from ? `${VISIT_STATUS_LABEL[h.from]} → ` : ""}
                {VISIT_STATUS_LABEL[h.to]} · {BY_LABEL[h.by]}
                {h.reason ? ` · 사유: ${h.reason}` : ""}
              </li>
            ))}
          </ol>
        </details>
      ) : null}

      <section className={work.actions} aria-label="작업 상태">
        {visit.status === "COMPLETED" && visit.completedAt && (
          <p className={auth.hint}>
            {formatMonthDay(visit.completedAt)} {formatClock(visit.completedAt)}{" "}
            작업 완료
          </p>
        )}
        {actions.blockedReason ? (
          <p className={auth.hint}>{actions.blockedReason}</p>
        ) : (
          <button
            type="button"
            className={`${auth.button} ${actions.canComplete ? auth.primary : auth.secondary} ${auth.full}`}
            disabled={busy}
            onClick={() => {
              setMessage(null);
              dialog.current?.showModal();
            }}
          >
            {actions.canComplete ? "작업 완료" : "완료 정정"}
          </button>
        )}
        {message?.tone === "ok" && (
          <p role="status" className={auth.hint}>
            {message.text}
          </p>
        )}
      </section>
      <dialog
        ref={dialog}
        className={styles.safetyDialog}
        aria-labelledby="visit-decision"
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        onClose={() => {
          setReason("");
        }}
      >
        <h2 id="visit-decision" className={auth.sectionTitle}>
          {actions.canComplete ? "작업을 완료할까요?" : "완료를 정정할까요?"}
        </h2>
        <p className={styles.cardNote}>
          {actions.canComplete
            ? "일정에 완료 시각이 기록돼요. 예시 금액은 청구되지 않아요."
            : "예약 확정 상태로 돌아가요. 이전 완료 기록과 정정 사유는 이력에 남아요."}
        </p>
        {actions.canCorrect && (
          <>
            <label className={auth.label} htmlFor="correct-reason">
              정정 사유 (필수)
            </label>
            <input
              id="correct-reason"
              className={work.reasonInput}
              value={reason}
              maxLength={MAX_REASON_LENGTH + 50}
              placeholder="예: 다른 예약을 눌렀어요"
              aria-invalid={reason.length > 0 && Boolean(reasonInvalid)}
              onChange={(e) => setReason(e.target.value)}
            />
            {reason.length > 0 && reasonInvalid ? (
              <p className={auth.error}>{reasonInvalid}</p>
            ) : null}
          </>
        )}
        {message?.tone === "fail" && (
          <p role="alert" className={work.failBox}>
            {message.text}
          </p>
        )}
        <div className={`${styles.buttonRow} ${work.decision}`}>
          <button
            type="button"
            className={`${auth.button} ${auth.secondary}`}
            disabled={busy}
            onClick={() => dialog.current?.close()}
          >
            취소
          </button>
          <button
            type="button"
            className={`${auth.button} ${auth.primary}`}
            disabled={busy || (actions.canCorrect && Boolean(reasonInvalid))}
            onClick={() =>
              void (actions.canComplete
                ? run(
                    () => finishVisit(source, visit),
                    "작업 완료로 기록했어요.",
                  )
                : run(
                    () => undoCompletion(source, visit, reason),
                    "예약 확정 상태로 돌아갔어요.",
                  ))
            }
          >
            {busy ? "처리 중…" : actions.canComplete ? "완료하기" : "정정하기"}
          </button>
        </div>
      </dialog>
    </>
  );
}
