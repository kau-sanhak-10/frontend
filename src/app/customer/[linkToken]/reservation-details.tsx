"use client";

import { useEffect, useRef, useState } from "react";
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

type Detail = Awaited<ReturnType<typeof getCustomerReservation>>;
type Change = Awaited<ReturnType<typeof getCustomerReservationChanges>>[number];
type Action = Parameters<typeof actOnCustomerReservation>[2];
type Address = Awaited<ReturnType<typeof searchReservationAddresses>>[number];

export default function ReservationDetails({
  detail,
  token,
  onChange,
  onBusy,
  onExpired,
}: {
  detail: Detail;
  token: string;
  onChange: (value: Detail) => void;
  onBusy: (value: boolean) => void;
  onExpired: () => void;
}) {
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
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const active = detail.activeChange;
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
    <div className={styles.reservationActions}>
      <dl className={styles.review}>
        <dt>예약번호</dt>
        <dd>{detail.reservationId}</dd>
        <dt>방문시간</dt>
        <dd>
          {formatVisit(detail.startAt)} ~ {formatVisit(detail.endAt, true)}
        </dd>
        <dt>방문주소</dt>
        <dd>{detail.address}</dd>
        <dt>예약 상태</dt>
        <dd>{reservationStatuses[detail.status]}</dd>
      </dl>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {active && (
        <>
          <h2>{reservationChangeLabels[active.status]}</h2>
          <p>변경이 확정되기 전까지 위의 기존 예약이 유지돼요.</p>
          {active.note && <p>{active.note}</p>}
          {active.proposed && (
            <p>
              제안 시간: {formatVisit(active.proposed.startAt)} ~{" "}
              {formatVisit(active.proposed.endAt, true)}
            </p>
          )}
          {active.proposedAddress && <p>변경 주소: {active.proposedAddress}</p>}
          {active.expiresAt && (
            <p>수락 기한: {formatVisit(active.expiresAt)}</p>
          )}
          {active.status === "PROPOSED" &&
            detail.status === "CONFIRMED" &&
            !mode && (
              <>
                <button
                  className={styles.primary}
                  disabled={busy || stale}
                  onClick={() =>
                    void run({ type: "accept", changeId: active.id })
                  }
                >
                  제안 수락
                </button>
                <button
                  className={styles.textButton}
                  disabled={busy || stale}
                  onClick={() =>
                    void run({ type: "reject", changeId: active.id })
                  }
                >
                  제안 거절
                </button>
              </>
            )}
        </>
      )}
      {detail.status === "CONFIRMED" && !mode && (
        <>
          {!active && (
            <button
              className={styles.textButton}
              disabled={busy || stale}
              onClick={() => setMode("request")}
            >
              예약 변경 요청
            </button>
          )}
          <button
            className={styles.textButton}
            disabled={busy || stale}
            onClick={() => setMode("cancel")}
          >
            예약 취소
          </button>
        </>
      )}
      {mode === "request" && detail.status === "CONFIRMED" && !active && (
        <form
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
          <h2>희망 방문시간과 변경 사유</h2>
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
            className={styles.textButton}
            disabled={busy || !query.trim()}
            onClick={() => void run("address")}
          >
            주소 검색
          </button>
          {addresses?.length === 0 && <p role="status">검색 결과가 없어요.</p>}
          {addresses?.map((address) => (
            <button
              type="button"
              className={styles.textButton}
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
          <button
            type="submit"
            className={styles.primary}
            disabled={busy || stale || (!note && !selectedAddress)}
          >
            변경 요청 보내기
          </button>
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
      {mode === "cancel" && detail.status === "CONFIRMED" && (
        <>
          <p>이 방문 예약은 사장님 승인 없이 즉시 취소돼요.</p>
          <button
            className={styles.primary}
            disabled={busy || stale}
            onClick={() => void run({ type: "cancel" })}
          >
            방문 예약 즉시 취소
          </button>
          <button
            className={styles.textButton}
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
      <button
        className={styles.textButton}
        disabled={busy}
        onClick={() => void run()}
      >
        최신 예약 다시 확인
      </button>
      <button
        className={styles.textButton}
        disabled={busy}
        onClick={() => void run("history")}
      >
        변경 이력 보기
      </button>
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
    </div>
  );
}
