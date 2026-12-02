"use client";

import { useCallback, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import {
  kstDate,
  type AvailableVisits,
  type ConfirmedVisit,
  type VisitSlot,
} from "@/lib/customer-booking";
import CustomerBooking from "../booking";
import styles from "../intake.module.css";
import booking from "../booking.module.css";

function PreviewVerification({ verified }: { verified: () => void }) {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  return (
    <div className={booking.verification}>
      <div className={booking.sendRow}>
        <strong>010-••••-4321</strong>
        <button
          type="button"
          className={booking.secondary}
          onClick={() => setSent(true)}
        >
          인증번호 받기
        </button>
      </div>
      <label className={`${styles.field} ${booking.bookingOtp}`}>
        문자 인증번호
        <input
          placeholder="6자리 입력"
          inputMode="numeric"
          value={code}
          disabled={!sent}
          onChange={(event) =>
            setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
          }
        />
      </label>
      <button
        type="button"
        className={booking.secondary}
        disabled={code.length !== 6}
        onClick={verified}
      >
        인증번호 확인
      </button>
      <p className={styles.hint}>번호를 바꾸면 새 번호를 인증해야 해요.</p>
    </div>
  );
}

export default function BookingPreview({ scene }: { scene: string }) {
  const calls = useRef(0);
  const loadCalls = useRef(0);
  const keys = useRef(new Set<string>());
  const [back, setBack] = useState(false);
  const [verifications, setVerifications] = useState(0);
  const [lookups, setLookups] = useState(0);
  const lookupCalls = useRef(0);
  const requestCalls = useRef(new Set<string>());
  const [sentRequests, setSentRequests] = useState(0);
  const [managed, setManaged] = useState(false);
  const [stats, setStats] = useState({ calls: 0, keys: 0 });
  const load = useCallback(
    async (from: string, signal: AbortSignal): Promise<AvailableVisits> => {
      await new Promise((resolve) =>
        setTimeout(resolve, scene === "loading" ? 1500 : 20),
      );
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      loadCalls.current++;
      if (scene === "load-error" && loadCalls.current === 1)
        throw new Error("preview");
      if (scene === "owner" || scene === "safety")
        throw new ApiError(
          422,
          scene === "owner" ? "AUTO_BOOKING_DISABLED" : "SAFETY_CHECK_REQUIRED",
          "",
        );
      if (scene === "expired") throw new ApiError(401, "TOKEN_EXPIRED", "");
      // 이 페이지에서만 쓰는 명시적 예시. 운영 경로에 시간 후보를 생성하지 않는다.
      const first = Date.parse(`${from}T00:00:00+09:00`) + 86400_000;
      const empty = scene === "empty" || scene === "handoff-error";
      return {
        workMinutes: 60,
        days: Array.from({ length: 7 }, (_, index) => {
          const date = kstDate(new Date(first + index * 86400_000));
          return {
            date,
            emptyReason: empty ? "DAILY_LIMIT_REACHED" : null,
            slots: empty
              ? []
              : [
                  ["14:00", "15:00"],
                  ["15:30", "16:30"],
                  ["17:00", "18:00"],
                ].map(([start, end]) => ({
                  startAt: `${date}T${start}:00+09:00`,
                  endAt: `${date}T${end}:00+09:00`,
                })),
          };
        }),
      };
    },
    [scene],
  );
  function result(slot: VisitSlot): ConfirmedVisit {
    return {
      ...slot,
      reservationId: 101,
      status: "CONFIRMED",
      version: 0,
      notifications: [
        {
          recipient: "CUSTOMER",
          channel: "SMS",
          sendStatus: scene === "notification" ? "FAILED" : "PENDING",
        },
      ],
    };
  }
  return (
    <>
      <p className={styles.preview}>
        예약 화면 예시 · 실제 예약·문자 발송·외부 API 호출 없음
      </p>
      {managed ? (
        <main className={styles.shell}>
          <section className={styles.content}>
            <h1>예약 상세</h1>
            <p>화면 확인용이에요. 실제 예약은 바뀌지 않아요.</p>
            <button
              className={styles.primary}
              onClick={() => setManaged(false)}
            >
              예약 화면 다시 보기
            </button>
          </section>
        </main>
      ) : back ? (
        <main className={styles.shell}>
          <section className={styles.content}>
            <h1>상담으로 돌아왔어요</h1>
            <p>화면 확인용이에요. 실제 상담은 바뀌지 않아요.</p>
            <button className={styles.primary} onClick={() => setBack(false)}>
              예약 화면 다시 보기
            </button>
          </section>
        </main>
      ) : (
        <CustomerBooking
          businessName="한빛 보일러 · 화면 예시"
          visitAddress="화정동 ○○아파트 102동"
          phoneVerified={scene !== "unverified"}
          onBack={() => setBack(true)}
          onManage={() => setManaged(true)}
          onLoad={load}
          onRequestVisitTime={async (_date, _period, key) => {
            const seen = requestCalls.current.has(key);
            requestCalls.current.add(key);
            if (scene === "handoff-error" && !seen) return "handoff-only";
            setSentRequests((count) => count + 1);
          }}
          renderVerification={(verified) => (
            <PreviewVerification
              verified={() => {
                setVerifications((v) => v + 1);
                verified();
              }}
            />
          )}
          onExisting={async () => {
            setLookups(++lookupCalls.current);
            if (scene === "existing-error" && lookupCalls.current === 1)
              throw new Error("preview lookup failed");
            return result({
              startAt: "2026-12-01T14:00:00+09:00",
              endAt: "2026-12-01T15:00:00+09:00",
            });
          }}
          onConfirm={async (slot, key) => {
            calls.current++;
            keys.current.add(key);
            setStats({ calls: calls.current, keys: keys.current.size });
            if (calls.current === 1 && scene === "conflict")
              throw new ApiError(409, "SLOT_UNAVAILABLE", "", {
                reason: "OVERLAP",
              });
            if (calls.current === 1 && scene === "network")
              throw new Error("preview lost response");
            if (calls.current === 1 && scene === "key-reused")
              throw new ApiError(409, "IDEMPOTENCY_KEY_REUSED", "");
            if (calls.current === 1 && scene === "phone-expired")
              throw new ApiError(403, "PHONE_NOT_VERIFIED", "");
            if (scene === "existing" || scene === "existing-error")
              throw new ApiError(409, "RESERVATION_ALREADY_EXISTS", "", {
                reservationId: 101,
              });
            return result(slot);
          }}
        />
      )}
      <p className={styles.preview}>
        확인용: 확정 요청 {stats.calls}회 · 요청 식별자 {stats.keys}개 · 예시
        인증 {verifications}회 · 기존 예약 조회 {lookups}회 · 희망 시간 전달{" "}
        {sentRequests}회
      </p>
    </>
  );
}
