"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { createClientId } from "@/lib/customer-consultation";
import {
  bookingIssue,
  emptySlotReasons,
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
      <strong className={styles.summaryTime}>
        {formatVisit(slot.startAt)}–{formatVisit(slot.endAt, true)}
      </strong>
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
  onLoad,
  onConfirm,
  phoneVerified,
  onVerify,
  renderVerification,
  onExisting,
  onManage,
}: Props) {
  const [from, setFrom] = useState(() => kstDate());
  const [now, setNow] = useState(() => Date.now());
  const [attempt, setAttempt] = useState(0);
  const [available, setAvailable] = useState<AvailableVisits | null>(null);
  const [activeDate, setActiveDate] = useState("");
  const [selected, setSelected] = useState<VisitSlot | null>(null);
  const [review, setReview] = useState(false);
  const [verified, setVerified] = useState(phoneVerified);
  const [confirmed, setConfirmed] = useState<
    (BookingResult & { address?: string }) | null
  >(null);
  const [issue, setIssue] = useState<{
    kind: ReturnType<typeof bookingIssue>["kind"];
    message: string;
    reservationId?: number;
    slot?: VisitSlot;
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
  }, [review, confirmed]);
  useEffect(() => {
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
  }, [from, attempt, onLoad]);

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
                  confirming && problem.kind === "conflict"
                    ? (selected ?? undefined)
                    : undefined,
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
        setUncertain(false);
      }
    }, true);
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
  const canGoBack = !busy && !uncertain;
  const canRetry =
    issue?.kind === "conflict" || (issue?.kind === "retry" && !uncertain);
  return (
    <main className={base.shell}>
      <header className={base.header}>
        {!confirmed && (
          <button
            type="button"
            className={base.back}
            aria-label="이전 화면"
            disabled={!canGoBack}
            onClick={() => (review ? setReview(false) : onBack())}
          >
            <Image src="/customer/back.svg" alt="" width={22} height={22} />
          </button>
        )}
        <h1 ref={heading} tabIndex={-1}>
          {confirmed ? "내 예약" : review ? "예약 최종 확인" : "방문시간 선택"}
        </h1>
      </header>
      <section className={`${base.content} ${styles.content}`} aria-busy={busy}>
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
            {confirmed.status === "CONFIRMED" && (
              <p role="status">
                {failedNotifications
                  ? "예약은 확정됐어요. 안내 문자·알림 발송은 다시 확인 중이에요. 이 화면의 예약 내용을 확인해 주세요."
                  : "확정된 시간에 방문해요. 예약 내용은 이 화면에서 확인할 수 있어요."}
              </p>
            )}
            {onManage && (
              <div className={styles.group}>
                <h3>예약 관리</h3>
                <button type="button" className={styles.quiet} onClick={onBack}>
                  상담으로 돌아가기
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            {!review && <Progress current={3} />}
            <h2>
              {review
                ? "방문 예약을 확인해 주세요"
                : issue?.slot
                  ? "다른 방문시간을 선택해 주세요"
                  : "방문 가능한 시간을 골라 주세요"}
            </h2>
            {review && selected ? (
              <>
                <BookingSummary
                  slot={selected}
                  status="확정 전"
                  address={visitAddress}
                  business={businessName}
                />
                {verified && <p role="status">휴대전화 인증 완료</p>}
                {!verified && !blocked && (
                  <>
                    <p className={base.hint}>
                      예약을 확정하기 전에 방문정보에 입력한 번호를 인증해
                      주세요.
                    </p>
                    {renderVerification ? (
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
                    )}
                  </>
                )}
                {!blocked && (
                  <button
                    type="button"
                    className={`${base.textButton} ${styles.textLink}`}
                    disabled={!canGoBack}
                    onClick={() => setReview(false)}
                  >
                    시간 다시 선택
                  </button>
                )}
              </>
            ) : (
              !blocked &&
              !issue && (
                <>
                  {!available ? (
                    <div role="status" className={styles.group}>
                      <div className={styles.dateSkeleton} aria-hidden="true">
                        {Array.from({ length: 7 }, (_, i) => (
                          <span key={i} />
                        ))}
                      </div>
                      <div className={styles.slotSkeleton} aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </div>
                      <p>방문 가능한 시간을 불러오고 있어요…</p>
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
                      {day ? (
                        <fieldset className={styles.day} disabled={busy}>
                          <legend>
                            {visitDayLabel.format(asVisitDay(day.date))} ·
                            가능한 시간
                          </legend>
                          {day.slots.length ? (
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
                          ) : (
                            <p className={styles.notice}>
                              {emptySlotReasons[day.emptyReason ?? ""] ??
                                "방문 가능한 시간이 없어요."}
                            </p>
                          )}
                        </fieldset>
                      ) : (
                        <p className={styles.notice}>
                          조회한 기간에 방문 가능한 시간이 없어요. 다른 날짜를
                          선택해 주세요.
                        </p>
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
                      <div className={styles.options}>
                        <details>
                          <summary>다른 날짜로 조회하기</summary>
                          <label className={base.field}>
                            조회 시작일
                            <input
                              type="date"
                              value={from}
                              min={kstDate(new Date(now))}
                              disabled={!canGoBack}
                              onChange={(event) => {
                                if (!event.target.value) return;
                                setFrom(event.target.value);
                                setActiveDate("");
                                setAvailable(null);
                                setSelected(null);
                                setIssue(null);
                                requestKey.current = null;
                              }}
                            />
                          </label>
                        </details>
                        <p className={base.hint}>
                          예상 작업시간 {available.workMinutes}분 · 한국 시간
                          기준
                        </p>
                        <p className={base.hint}>
                          시간이 맞지 않으면 이전 화면에서 상담을 이어갈 수
                          있어요.
                        </p>
                      </div>
                    </>
                  )}
                </>
              )
            )}
            {issue && (
              <div
                className={
                  !review && issue.kind === "retry"
                    ? styles.loadError
                    : styles.notice
                }
                role="alert"
              >
                {!review && issue.kind === "retry" && (
                  <Image
                    src="/owner/schedule/info.svg"
                    alt=""
                    width={36}
                    height={36}
                  />
                )}
                {issue.slot && (
                  <p>다시 선택할 시간: {formatVisit(issue.slot.startAt)}</p>
                )}
                <p>
                  {!review && issue.kind === "retry"
                    ? "방문 가능 시간을 불러오지 못했어요."
                    : issue.message}
                </p>
                {!review && issue.kind === "retry" && (
                  <p className={base.hint}>
                    입력한 증상과 주소는 그대로 있어요.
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
                          if (!signal.aborted) setConfirmed(value);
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
                    가능시간 다시 불러오기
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
            예약 상세·변경·취소
          </button>
        ) : confirmed || blocked ? (
          <button type="button" className={base.primary} onClick={onBack}>
            상담으로 돌아가기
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
