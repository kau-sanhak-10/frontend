"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { ApiError } from "@/lib/api";
import { createClientId } from "@/lib/customer-consultation";
import {
  bookingIssue,
  formatVisit,
  kstDate,
  readAvailableVisits,
  readBookingResult,
  reservationStatuses,
  type AvailableVisits,
  type BookingResult,
  type VisitSlot,
} from "@/lib/customer-booking";
import base from "./intake.module.css";
import styles from "./booking.module.css";
import { Progress } from "./intake";

type Props = {
  businessName: string;
  visitAddress?: string;
  onBack: () => void;
  onConsultation?: () => void;
  onRequestVisitTime?: (
    date: string,
    period: string,
    key: string,
    signal: AbortSignal,
  ) => Promise<"handoff-only" | void>;
  onLoad: (from: string, signal: AbortSignal) => Promise<AvailableVisits>;
  onConfirm: (
    slot: VisitSlot,
    key: string,
    signal: AbortSignal,
    rechecking: boolean,
  ) => Promise<BookingResult>;
  phoneVerified: boolean;
  onVerify?: () => Promise<boolean>;
  renderVerification?: (verified: () => void) => ReactNode;
  onExisting?: (
    signal: AbortSignal,
    reservationId?: number,
  ) => Promise<BookingResult & { address?: string }>;
  onManage?: (reservationId: number) => void;
  onBooked?: (reservationId: number) => void;
  ownerMessage?: string;
  proposalTime?: string;
  /**
   * 사장님 확인 대기처럼 빈 시간을 고를 수 없을 때, 희망 시간 전달만 보여 줍니다.
   * 빈 시간 목록은 불러오지 않습니다.
   */
  requestOnly?: boolean;
  /** 이 기기에서 이미 전달한 희망 시간. 있으면 전달 완료 화면부터 보여 줍니다. */
  sentRequest?: { date: string; period: string } | null;
  onRequestSent?: (request: { date: string; period: string }) => void;
};

const visitDayLabel = new Intl.DateTimeFormat("ko-KR", {
  month: "long",
  day: "numeric",
  weekday: "short",
  timeZone: "Asia/Seoul",
});
const visitWeekday = new Intl.DateTimeFormat("ko-KR", {
  weekday: "short",
  timeZone: "Asia/Seoul",
});
const asVisitDay = (date: string) => new Date(`${date}T00:00:00+09:00`);
const visitMeridiem = new Intl.DateTimeFormat("ko-KR", {
  hour: "numeric",
  timeZone: "Asia/Seoul",
  hour12: true,
});
const visitPeriods = ["오전", "오후", "시간 무관"];
// 희망 시간은 오늘부터 14일 뒤까지만 받습니다.
const REQUEST_DAYS = 14;
const lastRequestDate = (now: number) =>
  kstDate(new Date(now + REQUEST_DAYS * 86_400_000));

function visitRange({ startAt, endAt }: VisitSlot) {
  const time = (value: string) => {
    const [period, hours] = visitMeridiem.format(new Date(value)).split(" ");
    const minutes = formatVisit(value, true).slice(-2);
    return [period, `${hours}${minutes === "00" ? "" : ` ${minutes}분`}`];
  };
  const [startPeriod, startTime] = time(startAt);
  const [endPeriod, endTime] = time(endAt);
  return `${visitDayLabel.format(new Date(startAt))} ${startPeriod} ${startTime}–${endPeriod === startPeriod ? "" : `${endPeriod} `}${endTime}`;
}

function BookingSummary({
  slot,
  status,
  address,
  business,
  reservationId,
}: {
  slot: VisitSlot;
  status: string;
  address?: string;
  business: string;
  reservationId?: number;
}) {
  return (
    <section className={styles.summary} aria-label="방문 예약 요약">
      <p className={styles.summaryLabel}>{status}</p>
      <strong className={styles.summaryTime}>{visitRange(slot)}</strong>
      {address && (
        <p className={styles.summaryAddress}>
          <span className={styles.summaryLabel}>방문 주소</span>
          {address}
        </p>
      )}
      <p className={styles.summaryMeta}>
        <span>{business}</span>
        {reservationId && <span>예약번호 {reservationId}</span>}
      </p>
    </section>
  );
}

export default function CustomerBooking({
  businessName,
  visitAddress,
  onBack,
  onConsultation = onBack,
  onRequestVisitTime,
  onLoad,
  onConfirm,
  phoneVerified,
  onVerify,
  renderVerification,
  onExisting,
  onManage,
  onBooked,
  ownerMessage,
  proposalTime,
  requestOnly = false,
  sentRequest = null,
  onRequestSent,
}: Props) {
  const [from] = useState(() => kstDate());
  const [now, setNow] = useState(() => Date.now());
  const [attempt, setAttempt] = useState(0);
  const [available, setAvailable] = useState<AvailableVisits | null>(null);
  const [activeDate, setActiveDate] = useState("");
  const [selected, setSelected] = useState<VisitSlot | null>(null);
  const [review, setReview] = useState(false);
  const [request, setRequest] = useState<"edit" | "sent" | null>(
    sentRequest ? "sent" : requestOnly ? "edit" : null,
  );
  const [requestedDate, setRequestedDate] = useState(sentRequest?.date ?? "");
  const [requestedPeriod, setRequestedPeriod] = useState(
    sentRequest?.period ?? "",
  );
  const [requestError, setRequestError] = useState("");
  const preferenceKey = useRef<string | null>(null);
  const [verified, setVerified] = useState(phoneVerified);
  const [confirmed, setConfirmed] = useState<
    (BookingResult & { address?: string }) | null
  >(null);
  const [issue, setIssue] = useState<{
    kind: ReturnType<typeof bookingIssue>["kind"];
    message: string;
    reservationId?: number;
    slot?: VisitSlot;
    overlap?: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const lock = useRef(false);
  const operation = useRef<AbortController | null>(null);
  const requestKey = useRef<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => () => operation.current?.abort(), []);
  useEffect(() => {
    if (review || confirmed) return;
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [review, confirmed]);
  useEffect(() => {
    heading.current?.focus();
  }, [review, confirmed, request, issue?.slot]);
  useEffect(() => {
    if (requestOnly) return;
    const controller = new AbortController();
    void onLoad(from, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted)
          setAvailable(readAvailableVisits(result));
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setIssue(bookingIssue(error));
      });
    return () => controller.abort();
  }, [from, attempt, onLoad, requestOnly]);

  function refresh() {
    setAvailable(null);
    setSelected(null);
    setReview(false);
    setIssue(null);
    requestKey.current = null;
    setAttempt((v) => v + 1);
  }
  async function act(
    task: (signal: AbortSignal) => Promise<void>,
    confirming = false,
    existing = false,
  ) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setIssue(null);
    const controller = new AbortController();
    operation.current = controller;
    try {
      await task(controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) {
        const problem = bookingIssue(error);
        setIssue(
          existing && problem.kind === "retry"
            ? {
                kind: "existing",
                message: "기존 예약을 불러오지 못했어요. 다시 확인해 주세요.",
                reservationId: issue?.reservationId,
              }
            : {
                ...problem,
                slot:
                  confirming &&
                  error instanceof ApiError &&
                  error.code === "SLOT_UNAVAILABLE"
                    ? (selected ?? undefined)
                    : undefined,
                overlap:
                  error instanceof ApiError &&
                  error.code === "SLOT_UNAVAILABLE" &&
                  !!error.result &&
                  typeof error.result === "object" &&
                  "reason" in error.result &&
                  error.result.reason === "OVERLAP",
              },
        );
        setUncertain(confirming && problem.kind === "retry");
        if (problem.kind === "verify") setVerified(false);
        if (problem.kind === "conflict") {
          setSelected(null);
          setReview(false);
        }
      }
    } finally {
      lock.current = false;
      operation.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  function confirm() {
    if (!selected || !verified) return;
    const candidate = selected;
    if (!requestKey.current) requestKey.current = createClientId();
    const key = requestKey.current;
    void act(async (signal) => {
      const result = readBookingResult(
        await onConfirm(candidate, key, signal, uncertain),
        true,
      );
      if (!signal.aborted) {
        setConfirmed({ ...result, address: visitAddress });
        onBooked?.(result.reservationId);
        setUncertain(false);
      }
    }, true);
  }
  function requestVisitTime() {
    if (
      !onRequestVisitTime ||
      requestedDate < kstDate() ||
      requestedDate > lastRequestDate(Date.now()) ||
      !requestedPeriod ||
      !verified
    )
      return;
    const key = (preferenceKey.current ??= createClientId());
    setRequestError("");
    void act(async (signal) => {
      try {
        const outcome = await onRequestVisitTime(
          requestedDate,
          requestedPeriod,
          key,
          signal,
        );
        if (signal.aborted) return;
        if (outcome === "handoff-only")
          setRequestError(
            "사장님 상담은 요청됐지만 희망 시간 전달 여부를 확인하지 못했어요. 다시 시도하거나 상담에서 시간을 알려주세요.",
          );
        else {
          setRequest("sent");
          onRequestSent?.({ date: requestedDate, period: requestedPeriod });
        }
      } catch {
        if (!signal.aborted)
          setRequestError(
            "희망 시간 전달 여부를 확인하지 못했어요. 다시 시도해 주세요.",
          );
      }
    });
  }
  const blocked =
    issue &&
    ["owner", "expired", "existing", "collecting"].includes(issue.kind);
  const failedNotifications = confirmed?.notifications?.some(
    (n) => n.sendStatus === "FAILED",
  );
  const day =
    available?.days.find((item) => item.date === activeDate) ??
    available?.days.find((item) =>
      item.slots.some((slot) => Date.parse(slot.startAt) > now),
    ) ??
    available?.days[0];
  const hasTimes = day?.slots.some((slot) => Date.parse(slot.startAt) > now);
  const canGoBack = !busy && !uncertain;
  const canRetry =
    issue?.kind === "conflict" || (issue?.kind === "retry" && !uncertain);
  const loadFailure = !review && issue?.kind === "retry";
  const conflict = issue?.slot;
  function goBack() {
    if (request === "sent") onConsultation();
    else if (request && requestOnly) onBack();
    else if (request) setRequest(null);
    else if (conflict) refresh();
    else if (review) setReview(false);
    else onBack();
  }
  return (
    <main className={base.shell}>
      <header className={base.header}>
        {!confirmed && (
          <button
            type="button"
            className={base.back}
            aria-label="이전 화면"
            disabled={!canGoBack}
            onClick={goBack}
          >
            <Image src="/customer/back.svg" alt="" width={22} height={22} />
          </button>
        )}
        <h1 ref={heading} tabIndex={-1}>
          {confirmed
            ? "내 예약"
            : request === "sent"
              ? "상담 요청 접수"
              : request
                ? "방문시간 상담"
                : conflict
                  ? "방문시간 확인"
                  : review
                    ? "예약 전 마지막 확인"
                    : "방문시간 선택"}
        </h1>
      </header>
      <section
        className={`${base.content} ${styles.content} ${confirmed || request === "sent" ? styles.resultContent : review ? styles.reviewContent : ""}`}
        aria-busy={busy}
      >
        {confirmed ? (
          <>
            <div className={styles.title}>
              <h2>
                {confirmed.status === "CONFIRMED"
                  ? "방문 예약이 확정됐어요"
                  : "방문 예약 상태"}
              </h2>
              <p>
                {confirmed.address
                  ? "방문시간과 주소를 확인해 주세요."
                  : "방문시간과 예약 상태를 확인해 주세요."}
              </p>
            </div>
            <BookingSummary
              slot={confirmed}
              status={`예약 ${reservationStatuses[confirmed.status]}`}
              address={confirmed.address}
              business={businessName}
              reservationId={confirmed.reservationId}
            />
            {confirmed.status === "CONFIRMED" && failedNotifications && (
              <p role="status">
                예약은 확정됐어요. 안내 문자·알림 발송은 다시 확인 중이에요. 이
                화면의 예약 내용을 확인해 주세요.
              </p>
            )}
            {onManage && (
              <div className={styles.manageGroup}>
                {ownerMessage && (
                  <p role="status" className={styles.ownerMessage}>
                    사장님: {ownerMessage}
                  </p>
                )}
                <button
                  type="button"
                  className={styles.quiet}
                  onClick={onConsultation}
                >
                  사장님과 채팅
                </button>
                <p className={base.hint}>
                  같은 업체 링크의 ‘내 문의’에서도 다시 확인할 수 있어요.
                </p>
              </div>
            )}
          </>
        ) : request === "edit" ? (
          <>
            <div className={`${styles.title} ${styles.requestTitle}`}>
              <h2>맞는 시간을 상의해보세요</h2>
              <p>사진과 접수 내용은 그대로 전달합니다.</p>
            </div>
            <div className={styles.group}>
              <h3>방문을 원하는 시간</h3>
              <div className={styles.requestFields}>
                <label className={base.field}>
                  방문 가능한 날짜
                  <input
                    type="date"
                    required
                    min={kstDate(new Date(now))}
                    max={lastRequestDate(now)}
                    disabled={busy}
                    value={requestedDate}
                    onChange={(event) => {
                      setRequestedDate(event.target.value);
                      preferenceKey.current = null;
                    }}
                  />
                </label>
                <label className={base.field}>
                  원하는 시간대
                  <select
                    required
                    disabled={busy}
                    value={requestedPeriod}
                    onChange={(event) => {
                      setRequestedPeriod(event.target.value);
                      preferenceKey.current = null;
                    }}
                  >
                    <option value="">시간대 선택</option>
                    {visitPeriods.map((period) => (
                      <option key={period} value={period}>
                        {period === "시간 무관" ? period : `${period} 시간대`}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
            <div className={styles.infoNotice}>
              <span aria-hidden="true">ⓘ</span>
              <div>
                <p>
                  사장님이 가능한 시간을 확인한 뒤 안내합니다. 아직 예약은
                  확정되지 않았어요.
                </p>
              </div>
            </div>
            {!verified && renderVerification && (
              <div className={styles.group}>
                <h3>휴대전화 인증</h3>
                <p className={base.hint}>
                  인증해 두면 나중에 문자 링크로 들어와도 이 문의를 다시 볼 수
                  있어요.
                </p>
                {renderVerification(() => setVerified(true))}
              </div>
            )}
            {requestError && (
              <p className={base.error} role="alert">
                {requestError}
              </p>
            )}
          </>
        ) : request === "sent" ? (
          <>
            <div className={styles.title}>
              <h2>요청 완료</h2>
              <p>사장님이 방문시간을 확정하면 문자로 알려드려요.</p>
            </div>
            <section className={styles.summary} aria-label="희망 방문시간">
              <p className={styles.requestBadge}>시간 상담 접수</p>
              <dl className={styles.requestValues}>
                <dt>희망 날짜</dt>
                <dd>{visitDayLabel.format(asVisitDay(requestedDate))}</dd>
                <dt>희망 시간대</dt>
                <dd>{requestedPeriod}</dd>
              </dl>
            </section>
            <div className={`${styles.notice} ${styles.warn}`}>
              <strong>아직 방문 예약은 확정되지 않았어요.</strong>
              <p>사장님이 다른 시간을 제안하면 이 상담에서 확인할 수 있어요.</p>
            </div>
          </>
        ) : conflict ? (
          <>
            <Progress current={3} />
            <h2>
              {issue?.overlap
                ? "이 시간은 방금 예약됐어요"
                : "이 시간은 예약할 수 없어요"}
            </h2>
            <div className={styles.notice}>
              <p>다시 선택할 시간</p>
              <strong>{formatVisit(conflict.startAt)}</strong>
            </div>
            <div className={styles.infoNotice}>
              <span aria-hidden="true">ⓘ</span>
              <div>
                <p>
                  사진과 접수 내용은 남아 있어요. 가능한 시간만 다시 골라주세요.
                </p>
              </div>
            </div>
          </>
        ) : (
          <>
            {!review && <Progress current={3} />}
            <h2>
              {review ? "방문 예약을 확인해 주세요" : "방문시간을 골라 주세요"}
            </h2>
            {review && selected ? (
              <>
                <BookingSummary
                  slot={selected}
                  status="확정 전"
                  address={visitAddress}
                  business={businessName}
                />
                {verified && (
                  <p role="status" className={styles.srOnly}>
                    휴대전화 인증 완료
                  </p>
                )}
                {!verified &&
                  !blocked &&
                  (renderVerification ? (
                    renderVerification(() => {
                      setVerified(true);
                      setIssue(null);
                    })
                  ) : (
                    <button
                      type="button"
                      className={styles.secondary}
                      disabled={busy || !onVerify || !!blocked}
                      onClick={() =>
                        void act(async (signal) => {
                          const ok = await onVerify!();
                          if (!signal.aborted) setVerified(ok);
                        })
                      }
                    >
                      {onVerify ? "휴대전화 인증" : "문자 인증 연결 준비 중"}
                    </button>
                  ))}
              </>
            ) : (
              !blocked &&
              !issue && (
                <>
                  {!available ? (
                    <div
                      role="status"
                      className={`${styles.group} ${styles.loading}`}
                    >
                      <div className={styles.dateSkeleton} aria-hidden="true">
                        {Array.from({ length: 7 }, (_, i) => (
                          <span key={i} />
                        ))}
                      </div>
                      <div
                        className={styles.headingSkeleton}
                        aria-hidden="true"
                      />
                      <div className={styles.slotSkeleton} aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </div>
                      <p>
                        업체 일정과 이동시간을 확인하고 있어요.
                        <br />
                        시간을 고르기 전까지는 예약이 잡히지 않아요.
                      </p>
                    </div>
                  ) : (
                    <>
                      {!!available.days.length && (
                        <div className={styles.dates} aria-label="방문 날짜">
                          {available.days.map((item) => (
                            <button
                              type="button"
                              key={item.date}
                              aria-label={visitDayLabel.format(
                                asVisitDay(item.date),
                              )}
                              aria-pressed={day?.date === item.date}
                              disabled={!canGoBack}
                              onClick={() => {
                                if (day?.date === item.date) return;
                                setActiveDate(item.date);
                                setSelected(null);
                                requestKey.current = null;
                              }}
                            >
                              <small>
                                {visitWeekday.format(asVisitDay(item.date))}
                              </small>
                              <strong>{Number(item.date.slice(-2))}</strong>
                            </button>
                          ))}
                        </div>
                      )}
                      {day && hasTimes ? (
                        <fieldset className={styles.day} disabled={busy}>
                          <legend>
                            {visitDayLabel.format(asVisitDay(day.date))} ·
                            가능한 시간
                          </legend>
                          <div className={styles.slots}>
                            {day.slots.map((slot) => (
                              <label key={slot.startAt}>
                                <input
                                  type="radio"
                                  name="visit-time"
                                  disabled={Date.parse(slot.startAt) <= now}
                                  checked={selected?.startAt === slot.startAt}
                                  onChange={() => {
                                    setSelected(slot);
                                    requestKey.current = null;
                                  }}
                                />
                                <span>
                                  {formatVisit(slot.startAt, true)}
                                  {selected?.startAt === slot.startAt && (
                                    <small aria-hidden="true">선택됨</small>
                                  )}
                                </span>
                              </label>
                            ))}
                          </div>
                        </fieldset>
                      ) : (
                        <div className={styles.notice}>
                          <strong>이날은 가능한 시간이 없어요.</strong>
                          <p>
                            위에서 다른 날짜를 고르면 가능한 시간을 바로 볼 수
                            있어요.
                          </p>
                        </div>
                      )}
                      {selected && (
                        <div className={styles.selection}>
                          <div>
                            <strong>선택한 방문시간</strong>
                            <strong>
                              {formatVisit(selected.startAt, true)}–
                              {formatVisit(selected.endAt, true)}
                            </strong>
                          </div>
                          <p>다음 화면에서 확인해야 예약이 확정돼요.</p>
                        </div>
                      )}
                      {hasTimes ? (
                        <p className={styles.timeHint}>
                          원하는 시간대가 없으신가요?
                          <br />
                          왼쪽 위 화살표를 두 번 누른 뒤, 상담 화면의 ‘직접
                          문의’로 사장님과 시간을 조율해 보세요.
                        </p>
                      ) : (
                        <div className={styles.options}>
                          <button
                            type="button"
                            className={styles.secondary}
                            disabled={!canGoBack}
                            onClick={
                              onRequestVisitTime
                                ? () => setRequest("edit")
                                : onConsultation
                            }
                          >
                            상담에서 사장님께 문의하기
                          </button>
                          <p className={base.hint}>
                            상담 요청으로 방문시간이 확정되지는 않아요.
                          </p>
                        </div>
                      )}
                    </>
                  )}
                </>
              )
            )}
            {issue && (
              <div
                className={loadFailure ? styles.loadError : styles.notice}
                role="alert"
              >
                {loadFailure && (
                  <Image
                    src="/owner/schedule/info.svg"
                    alt=""
                    width={36}
                    height={36}
                  />
                )}
                <p>
                  {loadFailure
                    ? "방문 가능 시간을 불러오지 못했어요."
                    : issue.message}
                </p>
                {loadFailure && (
                  <p className={base.hint}>
                    입력한 증상과 주소는 그대로 있어요.
                    <br />
                    아래 버튼으로 가능한 시간을 다시 불러와 주세요.
                  </p>
                )}
                {issue.kind === "owner" && (
                  <p className={base.hint}>
                    자동 예약은 확정되지 않았어요. 상담에서 안내를 확인해
                    주세요.
                  </p>
                )}
                {issue.kind === "retry" && uncertain && (
                  <p className={base.hint}>
                    중복 예약을 막기 위해 같은 요청으로 결과를 다시 확인해요.
                  </p>
                )}
                {issue.kind === "existing" && onExisting && (
                  <button
                    type="button"
                    className={styles.secondary}
                    disabled={busy}
                    onClick={() =>
                      void act(
                        async (signal) => {
                          const value = readBookingResult(
                            await onExisting(signal, issue.reservationId),
                          );
                          if (!signal.aborted) {
                            setConfirmed(value);
                            onBooked?.(value.reservationId);
                          }
                        },
                        false,
                        true,
                      )
                    }
                  >
                    기존 예약 확인
                  </button>
                )}
                {canRetry && (
                  <button
                    type="button"
                    className={styles.secondary}
                    onClick={refresh}
                  >
                    {loadFailure ? "다시 불러오기" : "가능시간 다시 불러오기"}
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </section>
      <footer className={base.footer}>
        {confirmed && onManage ? (
          <button
            type="button"
            className={base.primary}
            onClick={() => onManage(confirmed.reservationId)}
          >
            {proposalTime
              ? `${proposalTime} 변경 제안 확인`
              : "예약 상세·변경·취소"}
          </button>
        ) : confirmed || blocked || request === "sent" ? (
          <button
            type="button"
            className={base.primary}
            onClick={onConsultation}
          >
            {confirmed ? "문의로 가기" : "상담으로 돌아가기"}
          </button>
        ) : request === "edit" ? (
          <button
            type="button"
            className={base.primary}
            disabled={
              busy ||
              !requestedDate ||
              requestedDate < kstDate(new Date(now)) ||
              requestedDate > lastRequestDate(now) ||
              !requestedPeriod ||
              !verified
            }
            onClick={requestVisitTime}
          >
            {busy ? "전달 중…" : "희망 시간 전달"}
          </button>
        ) : conflict ? (
          <button type="button" className={base.primary} onClick={refresh}>
            다른 시간 선택
          </button>
        ) : review ? (
          <button
            type="button"
            className={base.primary}
            disabled={busy || !verified || !selected}
            onClick={confirm}
          >
            {busy
              ? "예약 결과 확인 중…"
              : uncertain
                ? "예약 결과 다시 확인"
                : "이 시간으로 예약 확정"}
          </button>
        ) : (
          <button
            type="button"
            className={base.primary}
            disabled={
              !selected ||
              Date.parse(selected.startAt) <= now ||
              busy ||
              !!issue
            }
            onClick={() => setReview(true)}
          >
            선택한 시간 확인
          </button>
        )}
      </footer>
    </main>
  );
}
