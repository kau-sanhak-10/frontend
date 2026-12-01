"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import {
  confirmOwnerVerification,
  requestOwnerVerification,
  withdrawOwner,
} from "@/lib/owner-auth/api";
import { authErrorMessage } from "@/lib/owner-auth/messages";
import { maskPhone } from "@/lib/owner-auth/phone";
import styles from "../_components/owner-auth.module.css";

type Verification = Awaited<ReturnType<typeof requestOwnerVerification>>;

export function OwnerWithdrawal({
  token,
  ownerId,
  phone,
  onSuccess,
}: {
  token: string;
  ownerId: number;
  phone: string;
  onSuccess: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [verification, setVerification] = useState<Verification | null>(null);
  const [verified, setVerified] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function run(step: "send" | "verify" | "withdraw") {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(12_000),
    ]);
    setBusy(true);
    setError("");
    try {
      if (step === "send") {
        const next = await requestOwnerVerification(phone, signal);
        if (!controller.signal.aborted) {
          setVerification(next);
          setVerified(false);
          setCode("");
        }
      } else if (verification && step === "verify") {
        const auth = await confirmOwnerVerification(
          verification.verificationId,
          code,
          signal,
        );
        if (auth.owner.ownerId !== ownerId)
          throw new Error("같은 업체 계정으로 확인해 주세요.");
        if (!controller.signal.aborted) {
          setVerified(true);
          setCode("");
        }
      } else if (verification && verified) {
        await withdrawOwner(
          token,
          ownerId,
          verification.verificationId,
          signal,
        );
        if (!controller.signal.aborted) onSuccess();
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      const code = cause instanceof ApiError ? cause.code : "";
      if (
        step === "send" &&
        cause instanceof ApiError &&
        cause.status === 429
      ) {
        const result = cause.result as { retryAfterSeconds?: number } | null;
        const seconds = result?.retryAfterSeconds;
        setError(
          authErrorMessage("SEND_LIMIT", {
            retryAfterSec: Number.isFinite(seconds) ? seconds : undefined,
          }),
        );
      } else if (cause instanceof ApiError && code === "WITHDRAWAL_BLOCKED") {
        const r = cause.result as {
          openInquiries?: number;
          activeReservations?: number;
        } | null;
        const counts =
          Number.isSafeInteger(r?.openInquiries) &&
          Number.isSafeInteger(r?.activeReservations)
            ? `미처리 문의 ${r?.openInquiries}건, 진행 중 방문 ${r?.activeReservations}건이 있어요.`
            : "아직 처리하지 않은 문의나 방문이 있어요.";
        setError(`${counts} 처리한 뒤 다시 요청해 주세요.`);
      } else {
        if (
          [
            "VERIFICATION_EXPIRED",
            "VERIFICATION_ATTEMPTS_EXCEEDED",
            "VERIFICATION_PURPOSE_MISMATCH",
          ].includes(code)
        ) {
          setVerification(null);
          setVerified(false);
          setCode("");
        }
        setError(
          code === "VERIFICATION_CODE_MISMATCH"
            ? "인증번호가 달라요. 받은 번호를 확인해 주세요."
            : step === "withdraw"
              ? "탈퇴 결과를 확인하지 못했어요. 계정 상태를 다시 확인해 주세요."
              : "인증을 완료하지 못했어요. 인증번호를 확인하거나 만료되면 다시 받아 주세요.",
        );
      }
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  if (!open)
    return (
      <button
        type="button"
        className={`${styles.button} ${styles.secondary} ${styles.full}`}
        onClick={() => setOpen(true)}
      >
        회원 탈퇴 안내
      </button>
    );

  return (
    <section className={styles.section} aria-busy={busy} aria-label="회원 탈퇴">
      <h2 className={styles.sectionTitle}>회원 탈퇴</h2>
      <p>
        탈퇴하면 모든 기기에서 로그아웃되고 접수 링크가 닫혀요. 기존 문의와
        예약은 자동으로 지우거나 취소하지 않아요.
      </p>
      <p>아직 끝내지 않은 문의나 예약이 있으면 먼저 처리해야 해요.</p>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {!verified ? (
        <form
          className={styles.form}
          onSubmit={(e) => {
            e.preventDefault();
            void run("verify");
          }}
        >
          <p className={styles.hint}>
            로그인 번호 {maskPhone(phone)}로 다시 인증해 주세요.
          </p>
          <button
            type="button"
            className={`${styles.button} ${styles.secondary}`}
            disabled={busy}
            onClick={() => void run("send")}
          >
            {verification ? "인증번호 다시 받기" : "인증번호 받기"}
          </button>
          {verification && (
            <label className={styles.field}>
              <span className={styles.label}>문자 인증번호</span>
              <input
                className={styles.input}
                autoComplete="one-time-code"
                inputMode="numeric"
                value={code}
                maxLength={6}
                disabled={busy}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              />
            </label>
          )}
          {verification && (
            <button
              type="submit"
              className={`${styles.button} ${styles.primary}`}
              disabled={busy || code.length !== 6}
            >
              인증번호 확인
            </button>
          )}
        </form>
      ) : (
        <button
          type="button"
          className={`${styles.button} ${styles.secondary}`}
          disabled={busy}
          onClick={() => void run("withdraw")}
        >
          회원 탈퇴 확정
        </button>
      )}
      <button
        type="button"
        className={styles.button}
        disabled={busy}
        onClick={() => {
          setVerification(null);
          setVerified(false);
          setCode("");
          setError("");
          setOpen(false);
        }}
      >
        계정 유지
      </button>
    </section>
  );
}
