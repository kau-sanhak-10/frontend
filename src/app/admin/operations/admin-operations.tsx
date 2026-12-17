"use client";

import Link from "next/link";
import {
  useCallback,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { AdminBar, AdminGate } from "../_components/admin-gate";
import admin from "../_components/admin.module.css";
import { useAdminLoad } from "../_components/use-admin-load";
import auth from "../../owner/_components/owner-auth.module.css";
import { ApiError } from "@/lib/api";
import { adminFailure } from "@/lib/admin/live-api";
import {
  autoBookingRate,
  loadAiCases,
  loadCurrentRules,
  loadFailedJobs,
  loadIntegrationStatus,
  loadRulesHistory,
  loadUsageStats,
  parseOptionalOwnerId,
  retryNotification,
  changedCorrectionRefs,
  reviewableCorrectionRef,
  saveAiCase,
  type AiCase,
  type AiCaseFilter,
  type CaseType,
  type ErrorCategory,
  type FailedJobType,
  type ReviewPriority,
  type ReviewStatus,
  type Usage,
} from "@/lib/admin/operations-api";
import { ADMIN_ERROR_MESSAGE } from "@/lib/admin/rules";
import type { AdminSession } from "@/lib/admin/session";
import type { AdminResult } from "@/lib/admin/types";

const secondary = `${auth.button} ${auth.secondary} ${auth.small}`;
const number = new Intl.NumberFormat("ko-KR");
const dateTime = new Intl.DateTimeFormat("ko-KR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Asia/Seoul",
});
const displayTime = (value?: string) =>
  value && Number.isFinite(Date.parse(value))
    ? dateTime.format(new Date(value))
    : "미확인";
const metric = (value?: number, suffix = "") =>
  typeof value === "number" && Number.isFinite(value)
    ? `${number.format(value)}${suffix}`
    : "미집계";
const displayCode = (value?: string | null) =>
  value && /^[A-Z][A-Z0-9_-]{0,63}$/.test(value) ? value : null;

const jobs: Record<FailedJobType, string> = {
  MESSAGE: "메시지",
  AI: "AI 분석",
  NOTIFICATION: "알림",
  PHOTO: "사진",
};
const integrationNames = {
  AI: "AI",
  SMS: "문자",
  WEB_PUSH: "웹 푸시",
  MAP: "지도",
};
const integrationStates = {
  UP: "정상",
  DEGRADED: "일부 실패",
  DOWN: "실패",
  UNKNOWN: "미확인",
};

async function read<T>(fetch: Promise<T>): Promise<AdminResult<T>> {
  try {
    return { ok: true, data: await fetch };
  } catch (error) {
    return adminFailure(error, "LOAD_FAILED");
  }
}

function Result<T>({
  result,
  reload,
  children,
  notFound,
}: {
  result: AdminResult<T> | null;
  reload: () => void;
  children: (data: T) => ReactNode;
  notFound?: string;
}) {
  if (result === null)
    return (
      <p role="status" className={auth.hint}>
        불러오는 중이에요…
      </p>
    );
  if (result.ok) return children(result.data);
  return (
    <div className={admin.opsStack}>
      <p role="status" className={admin.failBox}>
        {result.code === "NOT_FOUND" && notFound
          ? notFound
          : ADMIN_ERROR_MESSAGE[result.code]}
      </p>
      <button type="button" className={secondary} onClick={reload}>
        다시 불러오기
      </button>
    </div>
  );
}

function Pager({
  page,
  isLast,
  onPage,
  disabled,
}: {
  page: number;
  isLast: boolean;
  onPage: (page: number) => void;
  disabled?: boolean;
}) {
  if (isLast && page === 0) return null;
  return (
    <div className={admin.pager}>
      <button
        type="button"
        className={secondary}
        disabled={disabled || !page}
        onClick={() => onPage(page - 1)}
      >
        이전
      </button>
      <span className={auth.hint}>{page + 1}쪽</span>
      <button
        type="button"
        className={secondary}
        disabled={disabled || isLast}
        onClick={() => onPage(page + 1)}
      >
        다음
      </button>
    </div>
  );
}

export function AdminOperations() {
  return (
    <AdminGate>
      {(session) => (
        <main className={`${auth.page} ${admin.operations}`}>
          <AdminBar session={session} />
          <header className={admin.opsStack}>
            <Link href="/admin">업체 관리로 돌아가기</Link>
            <h1 className={auth.headerTitle}>운영 현황</h1>
            <p className={auth.hint}>
              실패 작업과 AI 사례를 확인하고, 업무 규칙과 이용량을 조회해요.
            </p>
          </header>
          {session.mode !== "live" ? (
            <p className={auth.info}>
              운영 현황은 실제 운영자 로그인에서 확인할 수 있어요. 예시
              로그인에는 운영 데이터를 표시하지 않아요.
            </p>
          ) : (
            <>
              <nav className={admin.opsNav} aria-label="운영 현황 항목">
                <a href="#ops-integrations">연동 상태</a>
                <a href="#ops-jobs">실패 작업</a>
                <a href="#ops-cases">AI 사례</a>
                <a href="#ops-rules">업무 규칙</a>
                <a href="#ops-usage">이용량</a>
              </nav>
              <Integrations session={session} />
              <FailedJobs session={session} />
              <AiCases session={session} />
              <Rules session={session} />
              <UsageStats session={session} />
            </>
          )}
        </main>
      )}
    </AdminGate>
  );
}

function Integrations({ session }: { session: AdminSession }) {
  const load = useCallback(
    () => read(loadIntegrationStatus(session)),
    [session],
  );
  const query = useAdminLoad(load);
  return (
    <section className={admin.opsSection} id="ops-integrations">
      <h2>연동 상태</h2>
      <Result {...query}>
        {(data) => (
          <>
            <p className={auth.hint}>
              확인 시각 {displayTime(data.checkedAt)} · 한국 시간
            </p>
            {data.integrations.length ? (
              <ul className={admin.opsList}>
                {data.integrations.map((item) => (
                  <li key={item.name}>
                    <strong>{integrationNames[item.name]}</strong>{" "}
                    <span>
                      {integrationStates[item.status]} ·{" "}
                      {item.mode === "FAKE" ? "모의 연동" : "실제 연동"}
                    </span>
                    <p className={auth.hint}>
                      호출 {metric(item.calls, "건")} · 실패{" "}
                      {metric(item.failures, "건")}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={auth.info}>연동 상태가 보고되지 않았어요.</p>
            )}
          </>
        )}
      </Result>
    </section>
  );
}

function FailedJobs({ session }: { session: AdminSession }) {
  const [filter, setFilter] = useState({
    type: "NOTIFICATION" as FailedJobType,
    page: 0,
  });
  const [busy, setBusy] = useState<number | null>(null);
  const sending = useRef(false);
  const [feedback, setFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const load = useCallback(
    () => read(loadFailedJobs(session, filter.type, filter.page)),
    [session, filter],
  );
  const query = useAdminLoad(load);

  async function send(jobId: number) {
    if (sending.current || filter.type !== "NOTIFICATION") return;
    if (!window.confirm(`실패 작업 ${jobId}의 알림을 다시 발송할까요?`)) return;
    sending.current = true;
    setBusy(jobId);
    setFeedback(null);
    try {
      const result = await retryNotification(session, jobId);
      const text = {
        SENT: "발송했어요.",
        FAILED: "다시 발송했지만 실패했어요.",
        SKIPPED: "현재 상태에서는 발송하지 않았어요.",
      }[result.status];
      setFeedback({
        ok: result.status === "SENT",
        text: `작업 ${jobId} · ${text} (시도 ${result.attemptCount}회)`,
      });
    } catch (error) {
      const text =
        error instanceof ApiError && error.status === 409
          ? "지금 재발송할 수 없어요. 최신 상태와 시도 횟수를 확인해 주세요."
          : "재발송 결과를 확인하지 못했어요. 다시 누르기 전에 최신 상태를 확인해 주세요.";
      setFeedback({ ok: false, text: `작업 ${jobId} · ${text}` });
    } finally {
      await query.reload();
      sending.current = false;
      setBusy(null);
    }
  }

  return (
    <section className={admin.opsSection} id="ops-jobs">
      <h2>실패 작업</h2>
      <label className={admin.opsField}>
        작업 유형
        <select
          className={admin.select}
          value={filter.type}
          disabled={busy !== null}
          onChange={(event) => {
            setFeedback(null);
            setFilter({ type: event.target.value as FailedJobType, page: 0 });
          }}
        >
          {Object.entries(jobs).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <p className={auth.hint}>
        알림만 재발송할 수 있어요. AI 분석의 오류 분류와 메모는 아래 AI 사례에
        남겨요.
      </p>
      {feedback ? (
        <p role="status" className={feedback.ok ? admin.okBox : admin.failBox}>
          {feedback.text}
        </p>
      ) : null}
      <Result {...query}>
        {(data) =>
          data.type !== filter.type || data.page !== filter.page ? null : (
            <>
              {data.content.length ? (
                <ul className={admin.opsList}>
                  {data.content.map((job) => (
                    <li key={job.jobId}>
                      <strong>작업 {job.jobId}</strong>
                      {" · "}
                      {job.status === "FAILED" ? "실패" : job.status}
                      <p className={auth.hint}>
                        {[
                          job.ownerId != null && `업체 ${job.ownerId}`,
                          job.inquiryId != null && `문의 ${job.inquiryId}`,
                          job.reservationId != null &&
                            `예약 ${job.reservationId}`,
                          displayCode(job.errorCode),
                          job.channel,
                          job.eventType,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      <p className={auth.hint}>
                        {displayTime(job.createdAt)}
                        {job.attemptCount != null
                          ? ` · 시도 ${job.attemptCount}회`
                          : ""}
                        {job.nextAttemptAt
                          ? ` · 다음 자동 시도 ${displayTime(job.nextAttemptAt)}`
                          : ""}
                      </p>
                      {data.type === "NOTIFICATION" &&
                      job.status === "FAILED" ? (
                        <button
                          type="button"
                          className={secondary}
                          disabled={busy !== null}
                          aria-label={`작업 ${job.jobId} 알림 재발송`}
                          onClick={() => void send(job.jobId)}
                        >
                          {busy === job.jobId
                            ? "재발송 확인 중…"
                            : "알림 재발송"}
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={auth.info}>
                  {data.page === 0
                    ? "표시할 실패 작업이 없어요."
                    : "이 페이지에 남은 실패 작업이 없어요."}
                </p>
              )}
              <Pager
                {...data}
                disabled={busy !== null}
                onPage={(page) => setFilter({ ...filter, page })}
              />
            </>
          )
        }
      </Result>
    </section>
  );
}

const caseTypes: Record<CaseType, string> = {
  FAILURE: "호출 실패",
  CORRECTED: "항목 정정",
  HANDOFF: "사장님 이관",
};
const reviewStatuses: Record<ReviewStatus, string> = {
  UNREVIEWED: "미검토",
  NEEDS_REVIEW: "추가 검토",
  CONFIRMED_ERROR: "오류 확정",
  NOT_ERROR: "오류 아님",
};
const errorCategories: Record<ErrorCategory, string> = {
  EXTRACTION: "정보 추출",
  CLASSIFICATION: "분류",
  MANUAL_SEARCH: "매뉴얼 검색",
  SUMMARY: "요약",
  FOLLOW_UP_QUESTION: "추가 질문",
  HANDOFF: "사장님 이관",
  OTHER: "기타",
};
const priorities: Record<ReviewPriority, string> = {
  HIGH: "높음",
  MEDIUM: "보통",
  LOW: "낮음",
};

function aiCaseOptions(labels: Record<string, string>, omit?: string) {
  return Object.entries(labels)
    .filter(([value]) => value !== omit)
    .map(([value, label]) => (
      <option key={value} value={value}>
        {label}
      </option>
    ));
}

function AiCases({ session }: { session: AdminSession }) {
  const [filter, setFilter] = useState<AiCaseFilter>({});
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [feedback, setFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const fetcher = useCallback(
    () => read(loadAiCases(session, filter)),
    [session, filter],
  );
  const query = useAdminLoad(fetcher);

  async function save(event: FormEvent<HTMLFormElement>, item: AiCase) {
    event.preventDefault();
    if (saving.current) return;
    const { decisionId } = item;
    const values = new FormData(event.currentTarget);
    const reviewStatus = values.get("reviewStatus") as Exclude<
      ReviewStatus,
      "UNREVIEWED"
    >;
    const errorCategory =
      reviewStatus !== "NOT_ERROR"
        ? ((values.get("errorCategory") || null) as ErrorCategory | null)
        : null;
    const priority =
      reviewStatus !== "NOT_ERROR"
        ? ((values.get("priority") || null) as ReviewPriority | null)
        : null;
    if (reviewStatus === "CONFIRMED_ERROR" && !errorCategory) {
      setFeedback({
        ok: false,
        text: `사례 ${decisionId}의 오류 단계를 선택해 주세요.`,
      });
      return;
    }
    saving.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      const saved = await saveAiCase(session, decisionId, {
        reviewStatus,
        errorCategory,
        priority,
        memo: String(values.get("memo") ?? "").trim() || null,
        reviewedCorrectionRefs:
          reviewStatus === "CONFIRMED_ERROR"
            ? changedCorrectionRefs(item.corrections, values)
            : undefined,
      });
      setFeedback({
        ok: true,
        text: `사례 ${decisionId}의 검토를 저장했어요: ${reviewStatuses[saved.reviewStatus]}.`,
      });
      await query.reload();
    } catch (error) {
      setFeedback({
        ok: false,
        text:
          error instanceof ApiError && error.code === "DATA_CONFLICT"
            ? `사례 ${decisionId}의 정정 항목이 바뀌었어요. 사례 조회로 최신 항목을 확인해 주세요.`
            : `사례 ${decisionId}의 검토 저장을 확인하지 못했어요. 다시 불러온 뒤 확인해 주세요.`,
      });
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return (
    <section className={admin.opsSection} id="ops-cases">
      <h2>AI 사례 검토</h2>
      <p className={auth.hint}>
        품질 개선용 기록입니다. 저장해도 실제 문의, 예약, 업무 규칙은 바뀌지
        않아요.
      </p>
      <form
        className={admin.opsFilters}
        onSubmit={(event) => {
          event.preventDefault();
          if (saving.current) return;
          const values = new FormData(event.currentTarget);
          const ownerId = parseOptionalOwnerId(
            String(values.get("ownerId") ?? ""),
          );
          if (
            ownerId !== undefined &&
            (!Number.isSafeInteger(ownerId) || ownerId < 1)
          ) {
            setFeedback({ ok: false, text: "업체 ID는 양의 정수예요." });
            return;
          }
          setFeedback(null);
          query.setResult(null);
          setFilter({
            caseType: (values.get("caseType") || undefined) as
              CaseType | undefined,
            reviewStatus: (values.get("reviewStatus") || undefined) as
              ReviewStatus | undefined,
            ownerId,
          });
        }}
      >
        <label className={admin.opsField}>
          사례 유형
          <select name="caseType" className={admin.select} disabled={busy}>
            <option value="">전체</option>
            {aiCaseOptions(caseTypes)}
          </select>
        </label>
        <label className={admin.opsField}>
          검토 상태
          <select name="reviewStatus" className={admin.select} disabled={busy}>
            <option value="">전체</option>
            {aiCaseOptions(reviewStatuses)}
          </select>
        </label>
        <label className={admin.opsField}>
          사례 업체 ID
          <input
            name="ownerId"
            className={admin.select}
            inputMode="numeric"
            pattern="[0-9]+"
            disabled={busy}
          />
        </label>
        <button type="submit" className={secondary} disabled={busy}>
          사례 조회
        </button>
      </form>
      {feedback ? (
        <p role="status" className={feedback.ok ? admin.okBox : admin.failBox}>
          {feedback.text}
        </p>
      ) : null}
      <Result
        {...query}
        notFound="현재 환경에서는 AI 사례 검토를 이용할 수 없어요. 서버 반영 후 다시 확인해 주세요."
      >
        {(data) =>
          data.page !== (filter.page ?? 0) ? null : (
            <>
              {data.content.length > 0 ? (
                data.content.map((item) => (
                  <AiCaseReview
                    key={item.decisionId}
                    item={item}
                    busy={busy}
                    onSave={save}
                  />
                ))
              ) : (
                <p className={auth.info}>조건에 맞는 AI 사례가 없어요.</p>
              )}
              <Pager
                {...data}
                disabled={busy}
                onPage={(page) => {
                  query.setResult(null);
                  setFilter({ ...filter, page });
                }}
              />
            </>
          )
        }
      </Result>
    </section>
  );
}

function AiCaseReview({
  item,
  busy,
  onSave,
}: {
  item: AiCase;
  busy: boolean;
  onSave: (event: FormEvent<HTMLFormElement>, item: AiCase) => void;
}) {
  const [status, setStatus] = useState<Exclude<ReviewStatus, "UNREVIEWED">>(
    item.reviewStatus === "UNREVIEWED" ? "NEEDS_REVIEW" : item.reviewStatus,
  );
  return (
    <details>
      <summary>
        사례 {item.decisionId} · {reviewStatuses[item.reviewStatus]}
        {item.caseTypes.length
          ? ` · ${item.caseTypes.map((type) => caseTypes[type]).join(", ")}`
          : ""}
      </summary>
      <div className={admin.opsReview}>
        <p className={auth.hint}>
          업체 {item.ownerId} · 문의 {item.inquiryId} ·{" "}
          {displayTime(item.createdAt)}
        </p>
        <p className={auth.hint}>
          {[
            item.failedStage || item.stage,
            item.status,
            item.errorCode,
            item.ruleReason,
          ]
            .map(displayCode)
            .filter(Boolean)
            .join(" · ")}
        </p>
        <p className={auth.hint}>
          모델 {item.modelName ?? "미확인"} · 프롬프트{" "}
          {item.promptVersion ?? "미확인"} · 규칙 {item.ruleVersion ?? "미확인"}{" "}
          · 매뉴얼 {item.manualVersion ?? "미확인"}
        </p>
        {item.corrections.length ? (
          <ul className={admin.opsList}>
            {item.corrections.map((correction, index) => {
              const ref = reviewableCorrectionRef(correction);
              return (
                <li key={ref ?? `${correction.fieldKey}-${index}`}>
                  <strong>
                    {correction.fieldKey} · {correction.correctedBy}
                  </strong>
                  <span>
                    {ref
                      ? `${correction.aiValue} → ${correction.correctedValue} · `
                      : "정정값 비공개 · "}
                    {ref && correction.confirmedAsAnswer
                      ? "평가 정답으로 확인"
                      : "정답 미확정"}
                  </span>
                  {ref && status === "CONFIRMED_ERROR" && (
                    <label>
                      <input
                        type="checkbox"
                        form={`review-${item.decisionId}`}
                        name="reviewedCorrectionRefs"
                        value={ref}
                        disabled={busy}
                        defaultChecked={correction.confirmedAsAnswer}
                      />
                      평가 정답으로 선택
                    </label>
                  )}
                </li>
              );
            })}
          </ul>
        ) : null}
        <form
          id={`review-${item.decisionId}`}
          className={admin.opsReviewForm}
          onSubmit={(event) => void onSave(event, item)}
        >
          <label className={admin.opsField}>
            검토 결과
            <select
              name="reviewStatus"
              className={admin.select}
              value={status}
              disabled={busy}
              onChange={(event) =>
                setStatus(
                  event.target.value as Exclude<ReviewStatus, "UNREVIEWED">,
                )
              }
            >
              {aiCaseOptions(reviewStatuses, "UNREVIEWED")}
            </select>
          </label>
          {status !== "NOT_ERROR" ? (
            <>
              <label className={admin.opsField}>
                오류 단계
                <select
                  name="errorCategory"
                  className={admin.select}
                  defaultValue={item.review?.errorCategory ?? ""}
                  required={status === "CONFIRMED_ERROR"}
                  disabled={busy}
                >
                  <option value="">미선택</option>
                  {aiCaseOptions(errorCategories)}
                </select>
              </label>
              <label className={admin.opsField}>
                개선 우선순위
                <select
                  name="priority"
                  className={admin.select}
                  defaultValue={item.review?.priority ?? ""}
                  disabled={busy}
                >
                  <option value="">미선택</option>
                  {aiCaseOptions(priorities)}
                </select>
              </label>
            </>
          ) : null}
          <label className={admin.opsField}>
            검토 메모
            <textarea
              name="memo"
              className={admin.textarea}
              defaultValue={item.review?.memo ?? ""}
              maxLength={500}
              disabled={busy}
              aria-describedby={`case-memo-${item.decisionId}`}
            />
          </label>
          <p className={auth.hint} id={`case-memo-${item.decisionId}`}>
            고객 이름·연락처·주소는 적지 마세요.
          </p>
          <button type="submit" className={secondary} disabled={busy}>
            검토 저장
          </button>
        </form>
      </div>
    </details>
  );
}

function RuleCommit({ sha }: { sha: string }) {
  if (!/^[0-9a-f]{7,40}$/i.test(sha) || /^0+$/.test(sha))
    return <code>{sha}</code>;
  return (
    <a
      href={`https://github.com/kau-sanhak-10/ai/commit/${sha}`}
      target="_blank"
      rel="noreferrer"
    >
      <code>{sha}</code>
    </a>
  );
}

function Rules({ session }: { session: AdminSession }) {
  const [page, setPage] = useState(0);
  const current = useCallback(() => read(loadCurrentRules(session)), [session]);
  const history = useCallback(
    () => read(loadRulesHistory(session, page)),
    [session, page],
  );
  const currentQuery = useAdminLoad(current);
  const historyQuery = useAdminLoad(history);
  return (
    <section className={admin.opsSection} id="ops-rules">
      <h2>업무 규칙</h2>
      <h3>현재 적용된 규칙</h3>
      <Result {...currentQuery}>
        {(data) => (
          <>
            <p className={auth.hint}>
              <strong>{data.version}</strong> · {displayTime(data.deployedAt)}{" "}
              배포
            </p>
            <p className={auth.hint}>
              <RuleCommit sha={data.commitSha} />
            </p>
            {data.files.map((file) => (
              <details key={file.path}>
                <summary>{file.path}</summary>
                <pre className={admin.opsCode}>{file.content}</pre>
              </details>
            ))}
          </>
        )}
      </Result>
      <h3>규칙 변경·배포 이력</h3>
      <Result {...historyQuery}>
        {(data) =>
          data.page !== page ? null : (
            <>
              {data.content.length ? (
                <ul className={admin.opsList}>
                  {data.content.map((entry) => (
                    <li key={entry.commitSha}>
                      <strong>{entry.message || "커밋 설명 없음"}</strong>
                      <p className={auth.hint}>
                        {entry.isCurrent
                          ? "현재 적용 중"
                          : entry.deployed
                            ? "배포됨"
                            : "미배포"}{" "}
                        · {entry.author || "작성자 미확인"} ·{" "}
                        {displayTime(entry.committedAt)}
                      </p>
                      <RuleCommit sha={entry.commitSha} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={auth.info}>표시할 이력이 없어요.</p>
              )}
              <Pager {...data} onPage={setPage} />
            </>
          )
        }
      </Result>
    </section>
  );
}

const stageLabels = [
  ["EXTRACT", "정보 추출"],
  ["DECIDE", "상황 판단"],
  ["SUMMARY", "요약"],
] as const;

function metrics(rows: string[][]) {
  return (
    <dl className={admin.opsMetrics}>
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function aiMetrics(ai: Usage["ai"]) {
  return [
    ["첫 호출", metric(ai?.firstCalls, "회")],
    ["재호출", metric(ai?.retries, "회")],
    ["실패", metric(ai?.failed, "회")],
    ["시간 초과", metric(ai?.timeout, "회")],
    ["잘못된 출력", metric(ai?.invalidOutput, "회")],
    ["이전 입력 결과 폐기", metric(ai?.stale, "회")],
    [
      "평균 / 최대 응답 시간",
      `${metric(ai?.avgLatencyMs, " ms")} / ${metric(ai?.maxLatencyMs, " ms")}`,
    ],
    ["재호출 누적 응답 시간", metric(ai?.retryLatencyMs, " ms")],
    [
      "첫 호출 토큰 · 입력 / 출력",
      `${metric(ai?.firstCallTokens?.input)} / ${metric(ai?.firstCallTokens?.output)}`,
    ],
    [
      "재호출 토큰 · 입력 / 출력",
      `${metric(ai?.retryTokens?.input)} / ${metric(ai?.retryTokens?.output)}`,
    ],
  ];
}

function UsageNumbers({ usage }: { usage: Usage }) {
  return (
    <>
      {metrics([
        ["신규 문의", metric(usage.inquiries, "건")],
        ["자동예약률", autoBookingRate(usage)],
        ["사장님 이관", metric(usage.handoffInquiries, "건")],
        ["사장님 답변·수정", metric(usage.ownerInterventions, "건")],
        ["추가 질문·사진 요청", metric(usage.followUpInquiries, "건")],
        ["생성 예약", metric(usage.reservations, "건")],
        ["확정 예약", metric(usage.confirmedReservations, "건")],
        ["방문 완료", metric(usage.completedReservations, "건")],
        ["취소 예약", metric(usage.canceledReservations, "건")],
        ["AI 호출", metric(usage.ai?.calls, "회")],
        ...aiMetrics(usage.ai),
      ])}
      <details>
        <summary>AI 단계별 호출 내역</summary>
        {stageLabels.map(([key, label]) => {
          const stage = usage.aiByStage?.[key];
          return (
            <div key={key} className={admin.opsStage}>
              <strong>
                {label} · {metric(stage?.calls, "회")}
              </strong>
              {stage && stage.calls > 0 && metrics(aiMetrics(stage))}
            </div>
          );
        })}
      </details>
    </>
  );
}

function UsageStats({ session }: { session: AdminSession }) {
  const [filter, setFilter] = useState<{
    from?: string;
    to?: string;
    ownerId?: number;
  }>({});
  const [invalid, setInvalid] = useState("");
  const load = useCallback(
    () => read(loadUsageStats(session, filter)),
    [session, filter],
  );
  const query = useAdminLoad(load);
  return (
    <section className={admin.opsSection} id="ops-usage">
      <h2>이용량</h2>
      <form
        className={admin.opsFilters}
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const from = String(fields.get("from") ?? "");
          const to = String(fields.get("to") ?? "");
          const ownerId = parseOptionalOwnerId(
            String(fields.get("ownerId") ?? ""),
          );
          if (
            (from &&
              to &&
              (from > to ||
                Date.parse(to) - Date.parse(from) >= 31 * 86_400_000)) ||
            (ownerId !== undefined &&
              (!Number.isSafeInteger(ownerId) || ownerId < 1))
          ) {
            setInvalid("조회 기간은 최대 31일이고, 업체 ID는 양의 정수예요.");
            return;
          }
          setInvalid("");
          setFilter({ from, to, ownerId });
        }}
      >
        <label className={admin.opsField}>
          시작일
          <input className={admin.select} name="from" type="date" />
        </label>
        <label className={admin.opsField}>
          종료일
          <input className={admin.select} name="to" type="date" />
        </label>
        <label className={admin.opsField}>
          업체 ID
          <input
            className={admin.select}
            name="ownerId"
            inputMode="numeric"
            pattern="[0-9]+"
            placeholder="전체 업체"
          />
        </label>
        <button className={secondary} type="submit">
          조회
        </button>
      </form>
      {invalid ? (
        <p className={admin.failBox} role="alert">
          {invalid}
        </p>
      ) : null}
      <p className={auth.hint}>
        한국 날짜 기준 최대 31일. 비워 두면 최근 7일을 조회해요. 토큰은 성공
        응답에 기록된 양입니다.
      </p>
      <Result {...query}>
        {(data) => (
          <>
            <h3>조회 합계</h3>
            <p className={auth.hint}>
              {data.from} ~ {data.to} · {displayTime(data.observedAt)} 기준
            </p>
            <details>
              <summary>집계 기준</summary>
              <p className={auth.hint}>
                기간 내 신규 문의 중 사장님 이관·답변·수정 없이 확정된 문의의
                비율이에요. 방문 완료는 포함하고 수동 예약과 취소는 제외해요.
                이관·답변·추가 질문은 항목별로 문의당 한 번만 세요.
              </p>
              <p className={auth.hint}>
                예약은 생성일, AI 호출은 기록일 기준이에요. 테스트를 포함한 운영
                기록으로, 실고객 실적과 다를 수 있어요.
              </p>
            </details>
            <UsageNumbers usage={data.total} />
            <h3>업체별 이용량</h3>
            {data.owners.length ? (
              data.owners.map((owner) => (
                <details key={owner.ownerId}>
                  <summary>
                    {owner.businessName} · 업체 {owner.ownerId} · 문의{" "}
                    {metric(owner.usage.inquiries, "건")}
                  </summary>
                  <UsageNumbers usage={owner.usage} />
                </details>
              ))
            ) : (
              <p className={auth.info}>
                조회 기간에 표시할 업체 이용량이 없어요.
              </p>
            )}
          </>
        )}
      </Result>
    </section>
  );
}
