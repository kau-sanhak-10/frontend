"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { formatVisit, reservationStatuses } from "@/lib/customer-booking";
import {
  actOnCustomerReservation,
  getCustomerReservation,
  getCustomerReservationChanges,
  reservationChangeLabels,
  searchReservationAddresses,
} from "@/lib/customer-booking-api";
import styles from "../intake.module.css";
import ui from "./reservation.module.css";

type Detail = Awaited<ReturnType<typeof getCustomerReservation>>;
type Change = Awaited<ReturnType<typeof getCustomerReservationChanges>>[number];
type Action = Parameters<typeof actOnCustomerReservation>[2];
type Address = Awaited<ReturnType<typeof searchReservationAddresses>>[number];

function ReservationSummary({
  label,
  start,
  end,
  address,
  number,
  businessName,
  proposed = false,
}: {
  label: string;
  start?: string;
  end?: string;
  address?: string;
  number?: number;
  businessName?: string;
  proposed?: boolean;
}) {
  return (
    <dl className={ui.summary} data-proposed={proposed || undefined}>
      <div>
        <dt className={ui.visuallyHidden}>예약 상태</dt>
        <dd className={ui.status}>{label}</dd>
      </div>
      {start && end && (
        <div>
          <dt className={proposed ? undefined : ui.visuallyHidden}>
            {proposed ? "제안 시간:" : "방문시간"}
          </dt>
          <dd className={ui.time}>
            {formatVisit(start)}–{formatVisit(end, true)}
          </dd>
        </div>
      )}
      {address && (
        <div>
          <dt>방문 주소</dt>
          <dd>{address}</dd>
        </div>
      )}
      {(businessName || number !== undefined) && (
        <div className={ui.receipt}>
          {businessName && (
            <>
              <dt className={ui.visuallyHidden}>업체</dt>
              <dd>{businessName}</dd>
            </>
          )}
          {number !== undefined && (
            <>
              <dt className={ui.reservationNumber}>예약번호</dt>
              <dd>{number}</dd>
            </>
          )}
        </div>
      )}
    </dl>
  );
}

export default function ReservationDetails({
  detail,
  token,
  onChange,
  onBusy,
  onExpired,
  onDone,
  onBack,
  businessName,
  onConsultation,
}: {
  detail: Detail;
  token: string;
  onChange: (value: Detail) => void;
  onBusy: (value: boolean) => void;
  onExpired: () => void;
  onDone?: () => void;
  onBack?: () => void;
  businessName?: string;
  onConsultation?: () => void;
}) {
  const requestId = useId();
  const [mode, setMode] = useState<"request" | "cancel" | null>(null);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [reason, setReason] = useState("");
  const [query, setQuery] = useState("");
  const [addresses, setAddresses] = useState<Address[] | null>(null);
  const [selectedAddress, setSelectedAddress] = useState<Address | null>(null);
  const [addressDetail, setAddressDetail] = useState("");
  const [history, setHistory] = useState<Change[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [expiredProposal, setExpiredProposal] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [accepted, setAccepted] = useState<{
    previous: Detail;
    version: number;
  } | null>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const active = detail.activeChange;
  const canceling = mode === "cancel" && detail.status === "CONFIRMED";
  const requesting =
    mode === "request" && detail.status === "CONFIRMED" && !active;
  const proposed =
    detail.status === "CONFIRMED" && active?.status === "PROPOSED";
  const proposalAddress =
    proposed && active.proposedAddress !== detail.address
      ? active.proposedAddress
      : null;
  const requested = active?.status === "REQUESTED";
  const canceled = detail.status === "CANCELED";
  const updated =
    !active &&
    detail.status === "CONFIRMED" &&
    accepted?.version === detail.version
      ? accepted.previous
      : null;
  const updatedTime =
    updated &&
    (updated.startAt !== detail.startAt || updated.endAt !== detail.endAt);
  const updatedAddress = updated && updated.address !== detail.address;
  const done = onDone ?? onBack;
  const contact = detail.contactPhone?.replace(/[^0-9+]/g, "");
  const title = canceling
    ? "예약 취소"
    : canceled
      ? "취소 완료"
      : requesting && expiredProposal
        ? "예약 변경 안내"
        : requesting
          ? "예약 변경·취소"
          : proposed
            ? proposalAddress
              ? "주소·시간 변경 확인"
              : "제안 시간 확인"
            : requested
              ? "변경 요청 내역"
              : updated
                ? "내 예약"
                : "예약 상세";
  const note = [
    date && `희망 날짜: ${date}`,
    time && `희망 시간: ${time}`,
    reason.trim(),
  ]
    .filter(Boolean)
    .join("\n");

  async function run(action?: Action | "history" | "address") {
    if (pending.current) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(12_000),
    ]);
    pending.current = controller;
    setBusy(true);
    onBusy(true);
    setError("");
    setNotice("");
    try {
      if (action === "history") {
        setHistory(
          await getCustomerReservationChanges(
            detail.reservationId,
            token,
            signal,
          ),
        );
        return;
      }
      if (action === "address") {
        setAddresses(
          await searchReservationAddresses(
            detail.reservationId,
            token,
            query,
            signal,
          ),
        );
        return;
      }
      const fresh = action
        ? await actOnCustomerReservation(detail, token, action, signal)
        : await getCustomerReservation(detail.reservationId, token, signal);
      if (controller.signal.aborted) return;
      onChange(fresh);
      setStale(false);
      setHistory(null);
      if (action) {
        setAccepted(
          action.type === "accept" &&
            fresh.status === "CONFIRMED" &&
            fresh.version > detail.version &&
            (detail.startAt !== fresh.startAt ||
              detail.endAt !== fresh.endAt ||
              detail.address !== fresh.address)
            ? { previous: detail, version: fresh.version }
            : null,
        );
        setMode(
          action.type === "reject" &&
            fresh.status === "CONFIRMED" &&
            !fresh.activeChange
            ? "request"
            : null,
        );
        setExpiredProposal(false);
        setDate("");
        setTime("");
        setReason("");
        setQuery("");
        setAddresses(null);
        setSelectedAddress(null);
        setAddressDetail("");
        if (
          (action.type === "cancel" && fresh.status !== "CANCELED") ||
          (action.type === "request" &&
            fresh.activeChange?.status !== "REQUESTED")
        )
          setNotice("최신 예약 상태를 확인했어요.");
      } else if (expiredProposal) {
        if (fresh.status === "CONFIRMED" && !fresh.activeChange)
          setMode("request");
        else setExpiredProposal(false);
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (cause instanceof ApiError && [401, 403].includes(cause.status)) {
        onExpired();
      } else if (action && action !== "history" && action !== "address") {
        setStale(true);
        if (
          cause instanceof ApiError &&
          cause.status === 409 &&
          cause.code === "CHANGE_EXPIRED"
        )
          setExpiredProposal(true);
        setError(
          cause instanceof ApiError && cause.status === 409
            ? "예약 또는 제안 상태가 바뀌었어요. 최신 예약을 확인한 뒤 다시 진행해 주세요."
            : "처리 결과를 확인하지 못했어요. 다시 요청하기 전에 최신 예약을 확인해 주세요.",
        );
      } else {
        setError(
          action === "history"
            ? "변경 이력을 불러오지 못했어요."
            : action === "address"
              ? "주소를 검색하지 못했어요. 잠시 뒤 다시 검색해 주세요."
              : "최신 예약을 불러오지 못했어요.",
        );
      }
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) {
        setBusy(false);
        onBusy(false);
      }
    }
  }

  const content = (
    <div className={ui.details}>
      <div className={ui.heading}>
        <h2>
          {canceling
            ? "이 방문 예약을 취소할까요?"
            : canceled
              ? "예약이 취소됐어요."
              : requesting
                ? expiredProposal
                  ? "새 희망 시간을 골라 주세요"
                  : "예약을 변경할까요?"
                : proposed
                  ? proposalAddress
                    ? "새 시간과 주소를 확인해 주세요"
                    : "사장님이 새 시간을 제안했어요"
                  : updated
                    ? updatedAddress
                      ? updatedTime
                        ? "주소와 시간이 변경됐어요"
                        : "방문 주소가 변경됐어요"
                      : "예약 시간이 변경됐어요"
                    : active?.status === "REQUESTED"
                      ? "시간 변경을 요청했어요"
                      : "현재 예약을 확인해 주세요"}
        </h2>
        {canceling && <p>취소할 날짜와 주소를 다시 확인해 주세요.</p>}
        {canceled && <p>이 예약으로는 방문하지 않아요.</p>}
        {updated && <p>최종 방문 일정을 확인해 주세요.</p>}
        {proposed && proposalAddress && !canceling && (
          <p>사장님이 보낸 제안을 확인해 주세요.</p>
        )}
        {requested && !canceling && (
          <span className={ui.badge}>사장님 확인 중</span>
        )}
        {requesting && expiredProposal && (
          <p className={ui.changeInfo}>
            제안 시간이 지나 기존 방문 일정은 그대로예요.
          </p>
        )}
      </div>
      <div className={ui.schedule}>
        <ReservationSummary
          label={
            canceling
              ? "취소할 예약"
              : canceled
                ? "취소된 예약"
                : requested || (requesting && expiredProposal)
                  ? "유지되는 예약"
                  : requesting
                    ? "현재 예약 · 확정"
                    : proposed
                      ? "현재 예약"
                      : updated
                        ? "변경 확정"
                        : reservationStatuses[detail.status]
          }
          start={detail.startAt}
          end={detail.endAt}
          address={
            !proposed || proposalAddress || canceling
              ? detail.address
              : undefined
          }
          businessName={!proposed || canceling ? businessName : undefined}
          number={proposed && !canceling ? undefined : detail.reservationId}
        />
        {proposed && !canceling && (
          <ReservationSummary
            label="제안받은 예약"
            start={active.proposed?.startAt}
            end={active.proposed?.endAt}
            address={proposalAddress ?? undefined}
            proposed
          />
        )}
        {requested && !canceling && (
          <section className={ui.changeCard} aria-label="고객이 요청한 시간">
            <span className={ui.status}>고객이 요청한 시간 · 미확정</span>
            <p>{active.note ?? "입력한 희망 시간은 없어요."}</p>
            {active.proposedAddress && (
              <p>희망 방문 주소: {active.proposedAddress}</p>
            )}
          </section>
        )}
      </div>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {active && !canceling && (
        <div className={ui.changeInfo}>
          {!requested && !proposed && (
            <p className={ui.status}>
              {reservationChangeLabels[active.status]}
            </p>
          )}
          {active.expiresAt && (
            <p>수락 기한: {formatVisit(active.expiresAt)}</p>
          )}
          <p>
            {requested
              ? "사장님이 새로운 시간을 제안하기 전까지 기존 방문시간이 유지돼요."
              : "제안을 수락하기 전까지 기존 예약은 그대로예요."}
          </p>
        </div>
      )}
      {requested && !canceling && (
        <div className={ui.schedule}>
          {contact && (
            <a className={ui.secondaryLink} href={`tel:${contact}`}>
              업체에 문의하기
            </a>
          )}
          <button
            className={ui.secondary}
            disabled={busy}
            onClick={() => void run()}
          >
            {stale ? "최신 예약 다시 확인" : "제안 상태 다시 확인"}
          </button>
        </div>
      )}
      {proposed && !canceling && (
        <div className={ui.schedule}>
          <button
            className={proposalAddress ? styles.textButton : ui.secondary}
            disabled={busy || stale}
            onClick={() => void run({ type: "reject", changeId: active.id })}
          >
            다른 시간 요청
          </button>
          <button
            className={styles.textButton}
            disabled={busy || stale}
            onClick={() => setMode("cancel")}
          >
            예약 취소
          </button>
        </div>
      )}
      {updated && (
        <section className={ui.changeInfo} aria-label="바뀐 내용">
          <h3>바뀐 내용</h3>
          {updatedTime && (
            <p>
              이전 방문시간: {formatVisit(updated.startAt)}–
              {formatVisit(updated.endAt, true)}
            </p>
          )}
          {updatedAddress && <p>이전 방문주소: {updated.address}</p>}
          <p>예약번호는 그대로 유지돼요.</p>
        </section>
      )}
      {detail.status === "CONFIRMED" &&
        !canceling &&
        !proposed &&
        !updated &&
        !(requesting && expiredProposal) && (
          <div className={ui.options}>
            {!active && (
              <button
                className={ui.secondary}
                disabled={busy || stale}
                aria-pressed={requesting}
                onClick={() => setMode("request")}
              >
                {requesting ? "시간 변경" : "예약 변경 요청"}
              </button>
            )}
            <button
              className={ui.secondary}
              disabled={busy || stale}
              onClick={() => setMode("cancel")}
            >
              예약 취소
            </button>
          </div>
        )}
      {requesting && (
        <form
          id={requestId}
          className={styles.reservationActions}
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim() && !selectedAddress) {
              setError(
                "검색 결과에서 주소를 선택해 주세요. 주소를 바꾸지 않으려면 검색어를 지워 주세요.",
              );
              return;
            }
            void run({
              type: "request",
              note,
              addressChange: selectedAddress
                ? { ...selectedAddress, addressDetail: addressDetail.trim() }
                : undefined,
            });
          }}
        >
          {!expiredProposal && <h3>원하는 일정을 알려주세요</h3>}
          <div className={ui.options}>
            <label className={styles.field}>
              <span>희망 날짜</span>
              <input
                type="date"
                value={date}
                disabled={busy}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
            <label className={styles.field}>
              <span>희망 시간대</span>
              <input
                value={time}
                maxLength={50}
                placeholder="예: 오후 2~4시"
                disabled={busy}
                onChange={(e) => setTime(e.target.value)}
              />
            </label>
          </div>
          <label className={styles.field}>
            <span>변경 사유 (선택)</span>
            <textarea
              value={reason}
              maxLength={175}
              rows={3}
              disabled={busy}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <details className={ui.addressDisclosure}>
            <summary>방문 주소도 변경할까요?</summary>
            <label className={styles.field}>
              <span>변경할 방문주소 (선택)</span>
              <input
                value={query}
                maxLength={100}
                disabled={busy}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setAddresses(null);
                  setSelectedAddress(null);
                  setAddressDetail("");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (query.trim()) void run("address");
                  }
                }}
              />
            </label>
            <button
              type="button"
              className={ui.secondary}
              disabled={busy || !query.trim()}
              onClick={() => void run("address")}
            >
              주소 검색
            </button>
            {addresses?.length === 0 && (
              <p role="status">검색 결과가 없어요.</p>
            )}
            {addresses?.map((address) => (
              <button
                type="button"
                className={ui.secondary}
                key={`${address.address}-${address.lat}-${address.lng}`}
                disabled={busy}
                onClick={() => {
                  setSelectedAddress(address);
                  setAddresses(null);
                  setError("");
                }}
              >
                {address.address} 선택
              </button>
            ))}
            {selectedAddress && (
              <>
                <p role="status">선택한 주소: {selectedAddress.address}</p>
                <label className={styles.field}>
                  <span>상세주소 (선택)</span>
                  <input
                    value={addressDetail}
                    maxLength={50}
                    disabled={busy}
                    onChange={(e) => setAddressDetail(e.target.value)}
                  />
                </label>
              </>
            )}
          </details>
          <p className={styles.hint}>
            {expiredProposal
              ? "선택한 시간은 사장님에게 변경 요청으로 전달돼요. 바로 확정되지는 않아요."
              : "사장님이 제안한 일정을 수락하기 전까지 기존 예약이 유지돼요."}
          </p>
          {!onBack && (
            <button
              type="button"
              className={styles.textButton}
              disabled={busy}
              onClick={() => setMode(null)}
            >
              닫기
            </button>
          )}
        </form>
      )}
      {canceling && (
        <>
          <div className={ui.cancelNote}>
            <strong>사장님 승인 없이 바로 취소돼요.</strong>
            <p>진행 중인 변경 요청도 함께 종료돼요.</p>
          </div>
          <button
            className={ui.secondary}
            disabled={busy}
            onClick={() => setMode(null)}
          >
            예약 유지
          </button>
        </>
      )}
      {detail.status === "COMPLETED" && detail.contactPhone && (
        <a href={`tel:${detail.contactPhone.replace(/[^0-9+]/g, "")}`}>
          완료된 예약은 업체에 문의해 주세요.
        </a>
      )}
      {canceled && (
        <p className={ui.changeInfo}>사장님 일정에도 취소 상태가 반영돼요.</p>
      )}
      {(canceled || updated) && onConsultation && (
        <button
          className={styles.textButton}
          disabled={busy}
          onClick={onConsultation}
        >
          상담 내용 다시 보기
        </button>
      )}
      {((!canceling &&
        !requesting &&
        !requested &&
        !proposed &&
        !canceled &&
        !updated) ||
        (stale && !requested)) && (
        <div className={ui.utilities}>
          <button
            className={styles.textButton}
            disabled={busy}
            onClick={() => void run()}
          >
            최신 예약 다시 확인
          </button>
          {!mode && (
            <button
              className={styles.textButton}
              disabled={busy}
              onClick={() => void run("history")}
            >
              변경 이력 보기
            </button>
          )}
        </div>
      )}
      {history && (
        <ul aria-label="예약 변경 이력">
          {history.length === 0 ? (
            <li>변경 이력이 없어요.</li>
          ) : (
            history.map((change) => (
              <li key={change.id}>
                {reservationChangeLabels[change.status]}
                {change.proposed &&
                  ` · ${formatVisit(change.proposed.startAt)}`}
              </li>
            ))
          )}
        </ul>
      )}
      {(requesting ||
        canceling ||
        (proposed && !mode) ||
        ((canceled || updated || requested) && done)) && (
        <div className={ui.sticky}>
          {requesting ? (
            <button
              type="submit"
              form={requestId}
              className={styles.primary}
              disabled={busy || stale || (!note && !selectedAddress)}
            >
              {expiredProposal ? "다시 변경 요청 보내기" : "변경 요청 보내기"}
            </button>
          ) : canceling ? (
            <button
              className={[styles.primary, ui.destructive].join(" ")}
              disabled={busy || stale}
              onClick={() => void run({ type: "cancel" })}
            >
              예약 취소하기
            </button>
          ) : proposed && !mode ? (
            <button
              className={styles.primary}
              disabled={busy || stale}
              onClick={() => void run({ type: "accept", changeId: active.id })}
            >
              {proposalAddress ? "주소·시간 변경 수락" : "제안 시간 수락"}
            </button>
          ) : (
            <button className={styles.primary} disabled={busy} onClick={done}>
              {requested ? "예약 내역으로" : "완료"}
            </button>
          )}
        </div>
      )}
    </div>
  );
  if (!onBack) return content;
  return (
    <main className={styles.shell}>
      <header className={styles.header}>
        {!updated && !canceled && (
          <button
            type="button"
            className={styles.back}
            aria-label="이전"
            disabled={busy}
            onClick={() => {
              if (mode) {
                setMode(null);
                setExpiredProposal(false);
              } else onBack();
            }}
          >
            <Image src="/customer/back.svg" width={22} height={22} alt="" />
          </button>
        )}
        <h1>{title}</h1>
      </header>
      <section
        className={`${styles.content} ${ui.pageContent}`}
        aria-busy={busy}
      >
        {content}
      </section>
    </main>
  );
}
