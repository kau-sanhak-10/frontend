"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import {
  getCustomerVisitInfo,
  requestCustomerCallback,
} from "@/lib/customer-api";
import styles from "../intake.module.css";

export default function CustomerCallback({
  inquiryId,
  token,
  onSent,
}: {
  inquiryId: number;
  token: string;
  onSent: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function run(submit: boolean) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(10_000),
    ]);
    setBusy(true);
    setError("");
    try {
      if (submit) {
        await requestCustomerCallback(inquiryId, token, name, phone, signal);
        if (!controller.signal.aborted) onSent();
      } else {
        const { visit } = await getCustomerVisitInfo(inquiryId, token, signal);
        if (!controller.signal.aborted) {
          setName(visit.name);
          setPhone(visit.phone);
        }
      }
    } catch (cause) {
      if (!controller.signal.aborted)
        setError(
          cause instanceof ApiError && [401, 403, 404].includes(cause.status)
            ? "상담 접근 권한을 확인할 수 없어요. 상담을 다시 열어 주세요."
            : submit
              ? "회신 요청 결과를 확인하지 못했어요. 이름과 번호를 확인하고 다시 시도해 주세요."
              : "방문정보를 불러오지 못했어요. 회신받을 연락처를 직접 입력해 주세요.",
        );
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  if (!open)
    return (
      <button
        type="button"
        className={styles.textButton}
        onClick={() => {
          setOpen(true);
          void run(false);
        }}
      >
        전화 회신 요청
      </button>
    );

  return (
    <form
      className={styles.reservationActions}
      onSubmit={(e) => {
        e.preventDefault();
        void run(true);
      }}
      aria-busy={busy}
    >
      <h2>전화 회신받을 연락처</h2>
      <p>여기서 바꾼 번호는 이번 회신에만 사용해요.</p>
      <label className={styles.field}>
        <span>회신받을 이름</span>
        <input
          required
          maxLength={50}
          value={name}
          disabled={busy}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label className={styles.field}>
        <span>회신받을 휴대전화번호</span>
        <input
          required
          type="tel"
          maxLength={20}
          value={phone}
          disabled={busy}
          onChange={(e) => setPhone(e.target.value)}
        />
      </label>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <button type="submit" className={styles.primary} disabled={busy}>
        전화 회신 요청 보내기
      </button>
      <button
        type="button"
        className={styles.textButton}
        disabled={busy}
        onClick={() => setOpen(false)}
      >
        상담으로 돌아가기
      </button>
    </form>
  );
}
