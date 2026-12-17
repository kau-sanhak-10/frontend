"use client";

import Link from "next/link";
import { ReceiptTime } from "./receipt-time";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { ApiError } from "@/lib/api";
import { createClientId } from "@/lib/customer-consultation";
import {
  ownerScheduleRequest,
  scheduleClock,
  scheduleDate,
  scheduleIso,
  scheduleIssue,
  type ScheduleDetail,
  type ScheduleItem,
} from "@/lib/owner-schedule-api";
import { getWorkTypes, searchOwnerLocation } from "@/lib/owner-settings-api";
import { fetchBookingPrefillLive } from "@/lib/owner-inquiries/live-api";
import { workCategories, type WorkType } from "@/lib/owner-settings";
import type { BookingPrefill, LoadResult } from "@/lib/owner-inquiries/types";
import { useLoad } from "../_components/use-load";
import auth from "../_components/owner-auth.module.css";
import styles from "./schedule.module.css";

type Address = { address: string; lat: number; lng: number };
type FormDataFromServer = {
  reservation?: ScheduleDetail;
  workTypes?: WorkType[];
  /** 문의로 예약 잡기: 폼에 채울 값. 불러오지 못했으면 null (직접 입력) */
  booking?: BookingPrefill | null;
};
type Confirmation = "outside" | "block-conflict";
export type Proposal = {
  changeId: number;
  startAt: number;
  addressChange: boolean;
};

export function LiveScheduleForm({
  token,
  mode,
  item,
  changeReservationId,
  expectedChangeId,
  inquiryId,
  date,
  open,
  onSaved,
  onBack,
  onPending,
  fromReceipt,
  onError,
}: {
  token: string;
  mode: "visit" | "block" | "change" | "cancel";
  item?: ScheduleItem;
  changeReservationId?: number;
  expectedChangeId?: number;
  /** 접수 상세에서 들어온 문의. 있으면 고객 정보를 채우고 예약에 문의를 연결합니다. (프론트 3) */
  inquiryId?: number;
  date: string;
  open: (mode: "visit" | "block") => void;
  onBack: () => void;
  onSaved: (date: string, message: string, proposal?: Proposal) => void;
  onPending: (pending: boolean) => void;
  fromReceipt?: boolean;
  onError: (error: unknown) => void;
}) {
  const reservationId = item?.serverId ?? changeReservationId;
  const formData = useCallback(async (): Promise<
    LoadResult<FormDataFromServer>
  > => {
    try {
      if (mode === "visit") {
        const [work, booking] = await Promise.all([
          getWorkTypes(token, AbortSignal.timeout(8000)),
          inquiryId
            ? fetchBookingPrefillLive(
                token,
                String(inquiryId),
                AbortSignal.timeout(8000),
              )
            : undefined,
        ]);
        return {
          ok: true,
          data: {
            ...work,
            booking: booking ? (booking.ok ? booking.data : null) : undefined,
          },
        };
      }
      if (mode === "block") return { ok: true, data: {} };
      const reservation = await ownerScheduleRequest<ScheduleDetail>(
        token,
        `reservations/${reservationId}`,
      );
      if (
        reservation?.reservationId !== reservationId ||
        !Number.isSafeInteger(reservation.version) ||
        !Number.isFinite(Date.parse(reservation.startAt)) ||
        !Number.isFinite(Date.parse(reservation.endAt))
      ) {
        throw new Error("예약을 확인하지 못했어요.");
      }
      return { ok: true, data: { reservation } };
    } catch (error) {
      onError(error);
      return { ok: false, code: "LOAD_FAILED" };
    }
  }, [mode, reservationId, inquiryId, token, onError]);
  const { result, reload } = useLoad(formData);
  const [chosenDay, setDay] = useState<string>();
  const [chosenStart, setStart] = useState<string>();
  const [endDay, setEndDay] = useState(item ? scheduleDate(item.endAt) : date);
  const [end, setEnd] = useState(item ? scheduleClock(item.endAt) : "19:00");
  const [query, setQuery] = useState("");
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [address, setAddress] = useState<Address | null>(null);
  // 문의에서 채운 주소를 사장님이 고치기 시작하면 더 이상 쓰지 않습니다.
  const [addressEdited, setAddressEdited] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchMessage, setSearchMessage] = useState("");
  const search = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const attempt = useRef<{ body: string; key: string } | null>(null);
  const [message, setMessage] = useState("");
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [retryVisit, setRetryVisit] = useState(false);

  useEffect(() => () => search.current?.abort(), []);

  const options = result?.ok
    ? result.data.workTypes?.filter(
        (type): type is WorkType & { workTypeId: number } =>
          type.isActive &&
          typeof type.workTypeId === "number" &&
          Number.isSafeInteger(type.workTypeId) &&
          type.workTypeId > 0,
      )
    : undefined;
  const current = result?.ok ? result.data.reservation : undefined;
  const initialTime = current ? Date.parse(current.startAt) : item?.startAt;
  const day = chosenDay ?? (initialTime ? scheduleDate(initialTime) : date);
  const start =
    chosenStart ?? (initialTime ? scheduleClock(initialTime) : "14:00");
  const booking = result?.ok ? result.data.booking : undefined;
  const bookingBlocked =
    !!booking && (booking.closed || booking.hasReservation);
  const shownQuery = addressEdited ? query : (booking?.address ?? query);
  const pickedAddress =
    address ?? (addressEdited ? null : (booking?.location ?? null));
  const bookingWorkTypeId = options?.find(
    (work) => work.workCategory === booking?.workCategory,
  )?.workTypeId;
  const requestChanged =
    !!current &&
    expectedChangeId !== undefined &&
    (current.activeChange?.changeId !== expectedChangeId ||
      current.activeChange?.status !== "REQUESTED");
  const editable = current?.status === "CONFIRMED" && !requestChanged;
  const canSubmit =
    mode === "block" ||
    (mode === "visit" ? !!options?.length && !bookingBlocked : editable);

  function clearMessage() {
    setConfirmation(null);
    setConfirmed(false);
    setMessage("");
  }

  async function searchAddress() {
    const query = shownQuery;
    if (!query.trim()) {
      setSearchMessage("도로명이나 지번을 입력해 주세요.");
      return;
    }
    search.current?.abort();
    const controller = new AbortController();
    search.current = controller;
    setAddresses([]);
    setSearchMessage("");
    setSearching(true);
    try {
      const matches = (
        await searchOwnerLocation(
          token,
          "addresses",
          query,
          AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        )
      ).filter((match): match is Address => "address" in match);
      if (!controller.signal.aborted) {
        setAddresses(matches);
        if (!matches.length)
          setSearchMessage(
            "검색 결과가 없어요. 도로명이나 지번을 다시 입력해 주세요.",
          );
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        onError(error);
        setSearchMessage("주소를 불러오지 못했어요. 다시 검색해 주세요.");
      }
    } finally {
      if (!controller.signal.aborted) setSearching(false);
    }
  }

  async function mutate(
    path: string,
    method: "POST" | "PUT" | "DELETE",
    body: Record<string, unknown> | undefined,
    nextDate: string,
    success: string,
    key?: string,
  ) {
    if (sending.current || uncertain) return;
    sending.current = true;
    setBusy(true);
    onPending(true);
    setMessage("");
    try {
      const result = await ownerScheduleRequest<{ changeId: number }>(
        token,
        path,
        { method, body, key },
      );
      onSaved(
        nextDate,
        success,
        typeof body?.proposedStartAt === "string" &&
          Number.isSafeInteger(result?.changeId)
          ? {
              changeId: result.changeId,
              startAt: Date.parse(body.proposedStartAt),
              addressChange: body.applyAddressChange === true,
            }
          : undefined,
      );
    } catch (error) {
      onError(error);
      const unknown =
        !(error instanceof ApiError) ||
        error.status >= 500 ||
        error.status === 408 ||
        error.code === "INVALID_RESPONSE";
      const retrySameVisit = unknown && mode === "visit" && !!key;
      setRetryVisit(retrySameVisit);
      if (
        error instanceof ApiError &&
        error.code === "SLOT_UNAVAILABLE" &&
        mode === "visit" &&
        (error.result as { reason?: string } | null)?.reason ===
          "OUTSIDE_BUSINESS_HOURS" &&
        !confirmed
      ) {
        setConfirmation("outside");
        setMessage(
          "영업시간 밖이에요. 이 시간에 예약할지 한 번 더 확인해 주세요.",
        );
      } else if (
        error instanceof ApiError &&
        error.code === "BLOCK_CONFLICTS_RESERVATION" &&
        path.startsWith("blocks") &&
        method !== "DELETE" &&
        !confirmed
      ) {
        setConfirmation("block-conflict");
        setMessage(
          "확정 예약과 겹쳐요. 차단 시간을 저장해도 기존 예약은 유지돼요.",
        );
      } else {
        if (retrySameVisit) {
          setMessage(
            "저장 여부를 확인하지 못했어요. 같은 요청을 다시 확인하거나 입력한 날짜의 일정을 먼저 확인해 주세요.",
          );
        } else if (unknown && !key && method === "POST") {
          setUncertain(true);
          setMessage(
            "저장 여부를 확인하지 못했어요. 일정으로 돌아가 반영됐는지 먼저 확인해 주세요.",
          );
        } else {
          setMessage(scheduleIssue(error));
        }
      }
    } finally {
      sending.current = false;
      setBusy(false);
      onPending(false);
    }
  }

  function retrySavedVisit() {
    const previous = attempt.current;
    if (!previous) return;
    void mutate(
      "reservations",
      "POST",
      JSON.parse(previous.body),
      day,
      "방문 예약을 저장했어요.",
      previous.key,
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !canSubmit ||
      sending.current ||
      uncertain ||
      retryVisit ||
      (confirmation && !confirmed)
    )
      return;
    const data = new FormData(event.currentTarget);
    const value = (key: string) => String(data.get(key) ?? "").trim();
    const startAt = scheduleIso(day, start);
    if (mode !== "cancel" && !Number.isFinite(Date.parse(startAt))) return;
    if (
      mode === "change" &&
      current &&
      !data.has("acceptAddress") &&
      Date.parse(startAt) === Date.parse(current.startAt)
    ) {
      setMessage("현재 예약과 다른 날짜나 시간을 선택해 주세요.");
      return;
    }
    if (mode === "visit") {
      const customerPhone = value("phone").replace(/[ -]/g, "");
      const workTypeId = Number(value("workTypeId"));
      if (
        !/^010\d{8}$/.test(customerPhone) ||
        !pickedAddress ||
        !options?.some((work) => work.workTypeId === workTypeId)
      ) {
        setMessage(
          "휴대전화번호와 작업 종류, 검색한 방문 주소를 확인해 주세요.",
        );
        return;
      }
      const body = {
        customerPhone,
        customerName: value("name") || null,
        ...pickedAddress,
        workTypeId,
        ...(inquiryId ? { inquiryId } : {}),
        startAt,
        acknowledgeOutsideHours: confirmation === "outside" && confirmed,
      };
      const serialized = JSON.stringify(body);
      if (attempt.current?.body !== serialized)
        attempt.current = { body: serialized, key: createClientId() };
      await mutate(
        "reservations",
        "POST",
        body,
        day,
        "방문 예약을 저장했어요.",
        attempt.current.key,
      );
    } else if (mode === "block") {
      const endAt = scheduleIso(endDay, end);
      if (!(Date.parse(endAt) > Date.parse(startAt))) {
        setMessage("종료 시간은 시작 시간보다 늦어야 해요.");
        return;
      }
      await mutate(
        item ? `blocks/${reservationId}` : "blocks",
        item ? "PUT" : "POST",
        {
          startAt,
          endAt,
          reason: value("reason") || null,
          acknowledgeConflicts: confirmation === "block-conflict" && confirmed,
        },
        day,
        "예약 불가 시간을 저장했어요.",
      );
    } else if (mode === "change" && current) {
      const request = current.activeChange;
      await mutate(
        `reservations/${reservationId}/proposals`,
        "POST",
        {
          changeId: request?.changeId ?? null,
          proposedStartAt: startAt,
          applyAddressChange:
            !!request?.proposed?.address && data.has("acceptAddress"),
          note: value("reason") || null,
          baseVersion: current.version,
        },
        scheduleDate(Date.parse(current.startAt)),
        "변경을 제안했어요. 고객이 수락하기 전까지 기존 예약은 유지돼요.",
      );
    } else if (current) {
      const reason = value("reason");
      if (!reason) {
        setMessage("취소 사유를 입력해 주세요.");
        return;
      }
      await mutate(
        `reservations/${reservationId}/cancel`,
        "POST",
        { version: current.version, reason },
        scheduleDate(Date.parse(current.startAt)),
        "예약을 취소했어요.",
      );
    }
  }

  if (fromReceipt && mode === "change" && current && editable) {
    return (
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <ReceiptTime
            token={token}
            visit={current}
            day={day}
            start={chosenStart}
            onError={onError}
            pick={(date, time) => {
              setDay(date);
              setStart(time);
              if (!uncertain) clearMessage();
            }}
            disabled={uncertain}
            onCancel={onBack}
          >
            {message && (
              <p className={auth.notice} role="alert">
                {message}
              </p>
            )}
          </ReceiptTime>
        </fieldset>
      </form>
    );
  }
  return (
    <form
      className={auth.form}
      onSubmit={submit}
      onChange={() => {
        if (!uncertain) clearMessage();
      }}
    >
      {!item && !inquiryId && (mode === "visit" || mode === "block") && (
        <div className={styles.formSwitch} aria-label="일정 추가 유형">
          <button
            type="button"
            aria-pressed={mode === "visit"}
            disabled={busy || retryVisit}
            onClick={() => open("visit")}
          >
            방문 예약
          </button>
          <button
            type="button"
            aria-pressed={mode === "block"}
            disabled={busy || retryVisit}
            onClick={() => open("block")}
          >
            시간 비우기
          </button>
        </div>
      )}
      <fieldset className={styles.liveFields} disabled={busy || retryVisit}>
        {result === null && (
          <p className={auth.info} role="status">
            예약 정보를 불러오고 있어요.
          </p>
        )}
        {result && !result.ok && (
          <p className={auth.notice} role="alert">
            예약 정보를 불러오지 못했어요.{" "}
            <button
              type="button"
              className={styles.secondary}
              onClick={() => void reload()}
            >
              다시 불러오기
            </button>
          </p>
        )}
        {inquiryId && mode === "visit" && result?.ok && (
          <div className={auth.info} role="status">
            {booking === null ? (
              <p>
                문의 정보를 불러오지 못했어요. 고객 정보를 직접 입력해 주세요.
              </p>
            ) : booking?.closed ? (
              <p>종료된 문의라 예약을 잡을 수 없어요.</p>
            ) : booking?.hasReservation ? (
              <p>
                이 문의에는 이미 예약이 있어요.{" "}
                <Link href={`/owner/inquiries/${inquiryId}`}>
                  접수 상세 보기
                </Link>
              </p>
            ) : (
              <p>
                접수 내용으로 고객 정보를 채웠어요. 저장 전에 확인해 주세요.
              </p>
            )}
            {booking?.requestedTime && (
              <p>
                <strong>고객 희망 · {booking.requestedTime}</strong>
              </p>
            )}
            <p>
              고객 희망 시간과 다르면 채팅으로 먼저 확인해 주세요.{" "}
              <Link href={`/owner/inquiries/${inquiryId}/chat`}>대화 보기</Link>
            </p>
          </div>
        )}
        {current && (
          <p className={styles.current}>
            {current.customerName && <strong>{current.customerName} · </strong>}
            현재 예약 · {scheduleDate(Date.parse(current.startAt))}{" "}
            {scheduleClock(Date.parse(current.startAt))}–
            {scheduleClock(Date.parse(current.endAt))}
            {requestChanged
              ? " · 이 요청의 상태가 바뀌었어요. 변경 이력을 다시 확인해 주세요."
              : !editable && " · 변경하거나 취소할 수 없어요."}
          </p>
        )}
        {mode === "change" && editable && (
          <p className={auth.hint}>
            {current.activeChange?.status === "PROPOSED"
              ? "새 제안을 보내면 이전 제안을 대체해요. "
              : ""}
            고객이 수락하기 전까지 기존 예약은 유지돼요.
          </p>
        )}
        {mode !== "cancel" && (mode !== "change" || current) && (
          <>
            <div className={styles.twoColumns}>
              <label className={auth.field}>
                <span className={auth.label}>날짜</span>
                <input
                  className={auth.input}
                  type="date"
                  value={day}
                  required
                  onChange={(e) => {
                    if (endDay === day) setEndDay(e.target.value);
                    setDay(e.target.value);
                  }}
                />
              </label>
              <label className={auth.field}>
                <span className={auth.label}>시작 시간</span>
                <input
                  className={auth.input}
                  type="time"
                  value={start}
                  required
                  onChange={(e) => setStart(e.target.value)}
                />
              </label>
            </div>
            {mode === "block" && (
              <div className={styles.twoColumns}>
                <label className={auth.field}>
                  <span className={auth.label}>종료 날짜</span>
                  <input
                    className={auth.input}
                    type="date"
                    value={endDay}
                    required
                    onChange={(e) => setEndDay(e.target.value)}
                  />
                </label>
                <label className={auth.field}>
                  <span className={auth.label}>종료 시간</span>
                  <input
                    className={auth.input}
                    type="time"
                    value={end}
                    required
                    onChange={(e) => setEnd(e.target.value)}
                  />
                </label>
              </div>
            )}
          </>
        )}
        {mode === "visit" ? (
          <>
            <label className={auth.field}>
              <span className={auth.label}>작업 종류</span>
              <select
                key={result ? "loaded" : "loading"}
                required
                className={auth.input}
                name="workTypeId"
                defaultValue={bookingWorkTypeId ?? ""}
              >
                <option value="" disabled>
                  작업 종류를 선택해 주세요
                </option>
                {options?.map((work) => (
                  <option key={work.workTypeId} value={work.workTypeId}>
                    {workCategories[work.workCategory]} · {work.durationMinutes}
                    분
                  </option>
                ))}
              </select>
            </label>
            {result?.ok && !options?.length && (
              <p className={auth.info}>
                선택할 수 있는 작업이 없어요.{" "}
                <Link href="/owner/settings">업체 설정 확인</Link>
              </p>
            )}
            <label className={auth.field}>
              <span className={auth.label}>고객 이름 (선택)</span>
              <input
                key={result ? "loaded" : "loading"}
                className={auth.input}
                name="name"
                maxLength={50}
                defaultValue={booking?.name ?? ""}
              />
            </label>
            <label className={auth.field}>
              <span className={auth.label}>고객 휴대전화번호</span>
              <input
                key={result ? "loaded" : "loading"}
                className={auth.input}
                name="phone"
                type="tel"
                placeholder="010-0000-0000"
                autoComplete="off"
                maxLength={20}
                required
                defaultValue={booking?.phone ?? ""}
              />
            </label>
            <label className={auth.field}>
              <span className={auth.label}>방문 주소</span>
              <input
                className={auth.input}
                placeholder="동 이름과 도로명 주소"
                value={shownQuery}
                maxLength={100}
                onChange={(e) => {
                  search.current?.abort();
                  setSearching(false);
                  setAddressEdited(true);
                  setQuery(e.target.value);
                  setAddress(null);
                  setAddresses([]);
                  setSearchMessage("");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void searchAddress();
                  }
                }}
              />
            </label>
            <button
              type="button"
              className={styles.secondary}
              disabled={searching}
              onClick={() => void searchAddress()}
            >
              {searching ? "검색 중…" : "주소 검색"}
            </button>
            {searchMessage && (
              <p className={auth.notice} role="status">
                {searchMessage}
              </p>
            )}
            {addresses.map((match) => (
              <button
                className={styles.secondary}
                key={`${match.address}:${match.lat}:${match.lng}`}
                type="button"
                onClick={() => {
                  setQuery(shownQuery);
                  setAddress(match);
                  setAddressEdited(true);
                  setAddresses([]);
                  clearMessage();
                }}
              >
                {match.address}
              </button>
            ))}
            {pickedAddress && (
              <p className={auth.info} role="status">
                선택한 주소 · {pickedAddress.address}
              </p>
            )}
            {booking?.addressDetail && !addressEdited && (
              <p className={auth.hint}>
                상세 주소 · {booking.addressDetail} (고객 접수 내용)
              </p>
            )}
          </>
        ) : (
          <label className={auth.field}>
            <span className={auth.label}>
              {mode === "cancel" ? "취소 사유" : "사유 (선택)"}
            </span>
            <textarea
              rows={2}
              className={auth.input}
              name="reason"
              maxLength={mode === "block" ? 100 : 255}
              required={mode === "cancel"}
              defaultValue={mode === "block" ? (item?.memo ?? "") : ""}
            />
          </label>
        )}
        {mode === "change" && (
          <>
            {current?.activeChange?.proposed?.address && (
              <label className={styles.confirm}>
                <input
                  type="checkbox"
                  name="acceptAddress"
                  defaultChecked={current.activeChange.status === "PROPOSED"}
                />{" "}
                고객이 요청한 주소 반영: {current.activeChange.proposed.address}
              </label>
            )}
          </>
        )}
        {mode === "block" && (
          <p className={auth.hint}>
            이미 확정된 방문은 자동으로 취소되지 않아요.
          </p>
        )}
        {message && (
          <p className={auth.notice} role="alert">
            {message}
          </p>
        )}
        {confirmation && (
          <label className={styles.confirm}>
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => {
                e.stopPropagation();
                setConfirmed(e.target.checked);
              }}
            />
            {confirmation === "outside"
              ? "영업시간 밖인 것을 확인했어요."
              : "기존 예약을 유지하고 차단 시간을 추가해요."}
          </label>
        )}
        {mode === "block" && item && (
          <button
            className={styles.secondary}
            type="button"
            onClick={() =>
              void mutate(
                `blocks/${reservationId}`,
                "DELETE",
                undefined,
                date,
                "차단 시간을 해제했어요.",
              )
            }
          >
            차단 시간 해제
          </button>
        )}
        {!retryVisit && (
          <div className={styles.footer}>
            <button type="button" className={styles.secondary} onClick={onBack}>
              {mode === "cancel" ? "돌아가기" : "취소"}
            </button>
            <button
              className={styles.primary}
              data-danger={mode === "cancel"}
              type="submit"
              disabled={
                busy ||
                uncertain ||
                !canSubmit ||
                (!!confirmation && !confirmed)
              }
            >
              {busy
                ? "저장 중…"
                : {
                    visit: "예약 저장",
                    block: "차단 시간 저장",
                    change: "변경 시간 제안",
                    cancel: "예약 취소",
                  }[mode]}
            </button>
          </div>
        )}
      </fieldset>
      {retryVisit && (
        <button
          className={styles.primary}
          type="button"
          disabled={busy}
          onClick={retrySavedVisit}
        >
          {busy ? "확인 중…" : "같은 예약 요청 다시 확인"}
        </button>
      )}
    </form>
  );
}
