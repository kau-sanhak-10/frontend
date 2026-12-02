"use client";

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
  proposed = false,
}: {
  label: string;
  start?: string;
  end?: string;
  address: string;
  number?: number;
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
      <div>
        <dt>방문 주소</dt>
        <dd>{address}</dd>
      </div>
      {number !== undefined && (
        <div className={ui.receipt}>
          <dt>예약번호</dt>
          <dd>{number}</dd>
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
}: {
  detail: Detail;
  token: string;
  onChange: (value: Detail) => void;
  onBusy: (value: boolean) => void;
  onExpired: () => void;
  onDone?: () => void;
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
        setMode(null);
        setDate("");
        setTime("");
        setReason("");
        setQuery("");
        setAddresses(null);
        setSelectedAddress(null);
        setAddressDetail("");
        setNotice(
          action.type === "cancel"
            ? "최신 예약 상태를 확인했어요."
            : action.type === "request"
              ? "변경 요청을 보냈어요. 확정되기 전에는 기존 방문시간이 유지돼요."
              : "최신 예약과 변경 이력을 확인할 수 있어요.",
        );
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (cause instanceof ApiError && [401, 403].includes(cause.status)) {
        onExpired();
      } else if (action && action !== "history" && action !== "address") {
        setStale(true);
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

  return (
    <div className={ui.details}>
      <div className={ui.heading}>
        <h2>
          {canceling
            ? "이 방문 예약을 취소할까요?"
            : canceled
              ? "예약이 취소됐어요."
              : requesting
                ? "예약을 변경할까요?"
                : proposed
                  ? active.proposedAddress &&
                    active.proposedAddress !== detail.address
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
      </div>
      <div className={ui.schedule}>
        <ReservationSummary
          label={
            proposed && !canceling
              ? "현재 예약"
              : updated
                ? "변경 확정"
                : reservationStatuses[detail.status]
          }
          start={detail.startAt}
          end={detail.endAt}
          address={detail.address}
          number={proposed && !canceling ? undefined : detail.reservationId}
        />
        {proposed && !canceling && (
          <ReservationSummary
            label="제안받은 예약"
            start={active.proposed?.startAt}
            end={active.proposed?.endAt}
            address={active.proposedAddress ?? detail.address}
            proposed
          />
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
          <p className={ui.status}>{reservationChangeLabels[active.status]}</p>
          {active.note && <p>{active.note}</p>}
          {active.expiresAt && (
            <p>수락 기한: {formatVisit(active.expiresAt)}</p>
          )}
          <p>변경이 확정되기 전까지 위의 기존 예약이 유지돼요.</p>
          {proposed && !mode && (
            <button
              className={ui.secondary}
              disabled={busy || stale}
              onClick={() => void run({ type: "reject", changeId: active.id })}
            >
              제안 거절
            </button>
          )}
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
      {detail.status === "CONFIRMED" && !canceling && (
        <div className={ui.options}>
          {!active && (
            <button
              className={ui.secondary}
              disabled={busy || stale}
              aria-pressed={requesting}
              onClick={() => setMode("request")}
            >
              예약 변경 요청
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
          <h3>원하는 일정을 알려주세요</h3>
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
            <span>변경 사유</span>
            <textarea
              value={reason}
              maxLength={175}
              rows={3}
              disabled={busy}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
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
          {addresses?.length === 0 && <p role="status">검색 결과가 없어요.</p>}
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
          <p className={styles.hint}>
            사장님이 제안한 일정을 수락하기 전까지 기존 예약이 유지돼요.
          </p>
          <button
            type="button"
            className={styles.textButton}
            disabled={busy}
            onClick={() => setMode(null)}
          >
            닫기
          </button>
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
      {(!canceling || stale) && (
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
        ((canceled || updated) && onDone)) && (
        <div className={ui.sticky}>
          {requesting ? (
            <button
              type="submit"
              form={requestId}
              className={styles.primary}
              disabled={busy || stale || (!note && !selectedAddress)}
            >
              변경 요청 보내기
            </button>
          ) : canceling ? (
            <button
              className={[styles.primary, ui.destructive].join(" ")}
              disabled={busy || stale}
              onClick={() => void run({ type: "cancel" })}
            >
              방문 예약 즉시 취소
            </button>
          ) : proposed && !mode ? (
            <button
              className={styles.primary}
              disabled={busy || stale}
              onClick={() => void run({ type: "accept", changeId: active.id })}
            >
              제안 수락
            </button>
          ) : (
            <button className={styles.primary} disabled={busy} onClick={onDone}>
              완료
            </button>
          )}
        </div>
      )}
    </div>
  );
}
