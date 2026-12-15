"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { ApiError, requestApi } from "@/lib/api";
import { getCustomerVisitInfo } from "@/lib/customer-api";
import { workCategories } from "@/lib/owner-settings";
import { getCustomerReservation } from "@/lib/customer-booking-api";
import {
  formatVisit,
  isBookingStatus,
  isVisitSlot,
  reservationStatuses,
} from "@/lib/customer-booking";
import {
  activeExpiry,
  asRecord,
  validId,
  validTimestamp,
  type InquiryAccess,
  type RecoveryPurpose,
} from "@/lib/customer-verification";
import CustomerVerificationForm from "../customer-verification-form";
import styles from "../intake.module.css";
import ReservationDetails from "./reservation-details";
import ui from "./reservation.module.css";

type Restored = InquiryAccess & { expiresAt: string; photoConsent: boolean };
type Session = { accessToken: string; expiresAt: string };
type Item = {
  id: number;
  label: string;
  date: string;
  endAt?: string;
  work?: string;
  readOnly?: boolean;
};

export default function CustomerLookup({
  linkToken,
  allowDevLink,
  bookingEnabled,
  recoveryEnabled,
  businessName,
  onBack,
  onRestore,
}: {
  linkToken: string;
  allowDevLink: boolean;
  bookingEnabled: boolean;
  recoveryEnabled: boolean;
  businessName?: string;
  onBack: () => void;
  onRestore: (value: Restored) => void;
}) {
  const [purpose, setPurpose] = useState<RecoveryPurpose | null>(() =>
    recoveryEnabled && bookingEnabled
      ? null
      : recoveryEnabled
        ? "INQUIRY_ACCESS"
        : "RESERVATION_LOOKUP",
  );
  const [session, setSession] = useState<Session | null>(null);
  const [items, setItems] = useState<Item[] | null>(null);
  const [detail, setDetail] = useState<Awaited<
    ReturnType<typeof getCustomerReservation>
  > | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(
      () => {
        pending.current?.abort();
        setSession(null);
        setItems(null);
        setDetail(null);
        setBusy(false);
        setError("인증이 만료됐어요. 다시 인증해 주세요.");
      },
      Math.max(
        0,
        Math.min(2_147_483_647, Date.parse(session.expiresAt) - Date.now()),
      ),
    );
    return () => clearTimeout(timer);
  }, [session]);

  async function load(auth: Session, id?: number) {
    if (!purpose || pending.current) return;
    const inquiries = purpose === "INQUIRY_ACCESS";
    const root = `/api/v1/customer/${inquiries ? "inquiries" : "reservations"}`;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    const options = {
      headers: { Authorization: `Bearer ${auth.accessToken}` },
      signal: controller.signal,
    };
    try {
      if (id && inquiries) {
        const data = asRecord(
          await requestApi(`${root}/${id}/access-token`, {
            ...options,
            method: "POST",
          }),
        );
        const { inquiryId, inquiryToken, expiresAt } = data;
        if (
          inquiryId !== id ||
          typeof inquiryToken !== "string" ||
          !/^inq_[A-Za-z0-9_-]+$/.test(inquiryToken) ||
          !activeExpiry(expiresAt)
        )
          throw new Error("문의 접근을 확인하지 못했어요.");
        const info = await getCustomerVisitInfo(
          id,
          inquiryToken,
          controller.signal,
        );
        if (!controller.signal.aborted)
          onRestore({
            inquiryId: id,
            inquiryToken,
            expiresAt,
            photoConsent: info.photoConsent,
          });
      } else if (id) {
        const result = await getCustomerReservation(
          id,
          auth.accessToken,
          controller.signal,
        );
        if (!controller.signal.aborted) setDetail(result);
      } else {
        const data = asRecord(await requestApi(root, options));
        const rows = data[inquiries ? "inquiries" : "reservations"];
        if (!Array.isArray(rows)) throw new Error("목록을 확인하지 못했어요.");
        const list = rows.map((value): Item => {
          const row = asRecord(value);
          if (
            inquiries &&
            validId(row.inquiryId) &&
            validTimestamp(row.updatedAt) &&
            typeof row.status === "string"
          )
            return {
              id: row.inquiryId,
              date: row.updatedAt,
              readOnly: row.status === "CLOSED",
              label:
                row.status === "CLOSED"
                  ? "종료된 상담"
                  : typeof row.symptom === "string" && row.symptom
                    ? row.symptom
                    : "보일러 문의",
            };
          if (
            !inquiries &&
            isVisitSlot(row) &&
            validId(row.reservationId) &&
            isBookingStatus(row.status)
          )
            return {
              id: row.reservationId,
              date: row.startAt,
              endAt: row.endAt,
              label: reservationStatuses[row.status],
              work:
                typeof row.workCategory === "string" &&
                Object.hasOwn(workCategories, row.workCategory)
                  ? workCategories[
                      row.workCategory as keyof typeof workCategories
                    ]
                  : undefined,
            };
          throw new Error("목록을 확인하지 못했어요.");
        });
        if (!controller.signal.aborted) setItems(list);
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (cause instanceof ApiError && [401, 403].includes(cause.status)) {
        setSession(null);
        setItems(null);
        setDetail(null);
        setError("조회 권한을 확인할 수 없어요. 다시 인증해 주세요.");
      } else if (
        id &&
        cause instanceof ApiError &&
        (cause.status === 404 || (inquiries && cause.code === "INQUIRY_CLOSED"))
      ) {
        setItems(null);
        setError("이 내역은 더 이상 열 수 없어요. 목록을 다시 불러와 주세요.");
      } else {
        setError("내용을 불러오지 못했어요. 다시 시도해 주세요.");
      }
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function back() {
    if (detail) {
      setDetail(null);
      return;
    }
    if (!purpose || !recoveryEnabled || !bookingEnabled) return onBack();
    setPurpose(null);
    setSession(null);
    setItems(null);
    setError("");
  }
  function recoverInquiry() {
    setDetail(null);
    setSession(null);
    setItems(null);
    setError("");
    setPurpose("INQUIRY_ACCESS");
  }

  if (session && detail)
    return (
      <ReservationDetails
        key={detail.reservationId}
        detail={detail}
        token={session.accessToken}
        businessName={businessName}
        onBack={back}
        onDone={back}
        onConsultation={recoveryEnabled ? recoverInquiry : undefined}
        onChange={(value) => {
          setDetail(value);
          setItems(
            (previous) =>
              previous?.map((item) =>
                item.id === value.reservationId
                  ? {
                      ...item,
                      date: value.startAt,
                      endAt: value.endAt,
                      label: reservationStatuses[value.status],
                    }
                  : item,
              ) ?? null,
          );
        }}
        onBusy={setBusy}
        onExpired={() => {
          setSession(null);
          setItems(null);
          setDetail(null);
          setError("조회 권한을 확인할 수 없어요. 다시 인증해 주세요.");
        }}
      />
    );

  return (
    <main className={styles.shell}>
      <header className={styles.header}>
        <button
          type="button"
          className={styles.back}
          aria-label="이전"
          disabled={busy}
          onClick={back}
        >
          <Image src="/customer/back.svg" width={22} height={22} alt="" />
        </button>
        <h1>{session ? "내 상담·예약" : "상담·예약 다시 찾기"}</h1>
      </header>
      <section
        className={`${styles.content} ${ui.pageContent}`}
        aria-busy={busy}
      >
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        {!purpose ? (
          <div className={ui.lookup}>
            <div className={ui.heading}>
              <h2>어떤 내역을 찾을까요?</h2>
              <p>이 업체에 남긴 내역을 휴대전화로 확인할 수 있어요.</p>
            </div>
            <div className={ui.list}>
              <button
                type="button"
                className={ui.lookupCard}
                aria-label="문의로 가기"
                onClick={() => setPurpose("INQUIRY_ACCESS")}
              >
                <strong>문의로 가기</strong>
                <small>사장님이 보낸 메시지와 주고받은 사진을 확인해요.</small>
              </button>
              <button
                type="button"
                className={ui.lookupCard}
                aria-label="기존 예약 조회"
                onClick={() => setPurpose("RESERVATION_LOOKUP")}
              >
                <strong>기존 예약 조회</strong>
                <small>방문 시간과 예약 변경 내역을 확인해요.</small>
              </button>
            </div>
          </div>
        ) : !session ? (
          <div className={ui.lookup}>
            <div className={ui.heading}>
              <h2>휴대전화 번호를 확인해 주세요</h2>
              <p>상담할 때 남긴 번호로 본인을 확인해요.</p>
            </div>
            <div className={ui.scope}>
              <strong className={ui.status}>
                {purpose === "INQUIRY_ACCESS"
                  ? "내 문의 확인"
                  : "기존 예약 조회"}
              </strong>
              <p>
                {purpose === "INQUIRY_ACCESS" && bookingEnabled
                  ? "예약을 찾는 경우에는 ‘기존 예약 조회’에서 인증해요."
                  : `인증하면 이 업체에 남긴 본인 ${purpose === "INQUIRY_ACCESS" ? "상담" : "예약"} 내역만 보여요.`}
              </p>
            </div>
            <CustomerVerificationForm
              key={purpose}
              target={{ purpose, linkToken, allowDevLink }}
              confirmInFooter
              onVerified={(result) => {
                if (
                  !("accessToken" in result) ||
                  !result.accessToken ||
                  !result.expiresAt
                )
                  return;
                setSession(result);
                void load(result);
              }}
            />
          </div>
        ) : (
          <div className={ui.lookup}>
            <div className={ui.heading}>
              <h2>
                {purpose === "INQUIRY_ACCESS"
                  ? "어떤 문의를 확인할까요?"
                  : "내 예약을 확인해요"}
              </h2>
              <p>
                {businessName ?? "이 업체"}에 남긴 본인{" "}
                {purpose === "INQUIRY_ACCESS" ? "상담" : "예약"}만 보여요.
              </p>
            </div>
            {busy && <p role="status">불러오고 있어요…</p>}
            {items?.length === 0 && <p>조회할 수 있는 내역이 없어요.</p>}
            {!!items?.length && (
              <div className={ui.list}>
                {items.map((item) =>
                  purpose === "RESERVATION_LOOKUP" ? (
                    <article key={item.id} className={ui.listReservation}>
                      <span
                        className={ui.badge}
                        data-confirmed={item.label === "확정" || undefined}
                      >
                        예약 {item.label}
                      </span>
                      <strong className={ui.time}>
                        {formatVisit(item.date)}
                        {item.endAt && `–${formatVisit(item.endAt, true)}`}
                      </strong>
                      {(item.work || businessName) && (
                        <p>
                          {[item.work, businessName]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      )}
                      <div className={ui.cardAction}>
                        <button
                          className={ui.secondary}
                          type="button"
                          disabled={busy}
                          onClick={() => void load(session, item.id)}
                          aria-label={`예약 상세 보기 · ${formatVisit(item.date)} · ${item.label}`}
                        >
                          예약 상세 보기
                        </button>
                      </div>
                    </article>
                  ) : (
                    <button
                      key={item.id}
                      type="button"
                      className={ui.lookupCard}
                      aria-label={formatVisit(item.date) + " · " + item.label}
                      disabled={busy || item.readOnly}
                      onClick={() => void load(session, item.id)}
                    >
                      <strong>{item.label}</strong>
                      <small>최근 상담 · {formatVisit(item.date)}</small>
                    </button>
                  ),
                )}
              </div>
            )}
            {items === null && error && (
              <button
                className={ui.secondary}
                disabled={busy}
                onClick={() => void load(session)}
              >
                목록 다시 불러오기
              </button>
            )}
            {purpose === "RESERVATION_LOOKUP" && recoveryEnabled && (
              <div className={ui.recoverySwitch}>
                <p>휴대전화로 다시 인증하면 문의 내용을 확인할 수 있어요.</p>
                <button
                  type="button"
                  className={styles.textButton}
                  disabled={busy}
                  onClick={recoverInquiry}
                >
                  문의로 가기
                </button>
              </div>
            )}
            <div className={ui.sticky}>
              <button
                type="button"
                className={styles.primary}
                disabled={busy}
                onClick={back}
              >
                돌아가기
              </button>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
