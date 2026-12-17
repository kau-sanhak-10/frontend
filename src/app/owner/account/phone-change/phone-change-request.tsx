"use client";

import Link from "next/link";
import { useState } from "react";
import { useOwnerSession } from "@/lib/owner-auth/use-owner-session";
import { DetailHeader, Icon } from "../../business/controls";
import ui from "../../settings/settings.module.css";
import s from "../../business/business.module.css";
import styles from "../../_components/owner-auth.module.css";

import {
  formatPhone,
  isValidPhone,
  normalizePhone,
} from "@/lib/owner-auth/phone";

/** 로그인 번호 변경·분실 지원 요청. 번호를 잃어버린 사장님도 쓸 수 있도록 로그인 없이 엽니다. */
export function PhoneChangeRequestForm() {
  const [newPhone, setNewPhone] = useState("");
  const state = useOwnerSession();
  const account = state.status === "active";
  const back = account ? "/owner/account" : "/owner/login";
  const [company, setBusinessName] = useState<string | null>(null);
  const businessName = company ?? (account ? state.session.businessName : "");
  const [memo, setMemo] = useState("");
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [businessError, setBusinessError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const phoneOk = isValidPhone(newPhone);
    const businessOk = businessName.trim().length > 0;
    setPhoneError(phoneOk ? null : "새 휴대전화번호를 정확히 입력해 주세요.");
    setBusinessError(
      businessOk ? null : "업체명 또는 기존 번호를 입력해 주세요.",
    );
    if (!phoneOk || !businessOk) return;

    setSubmitting(true);
    setSubmitError(null);

    const request = [
      "로그인 번호 변경 요청",
      "업체 확인 정보: " + businessName.trim(),
      "새 번호: " + formatPhone(newPhone),
      memo.trim(),
    ]
      .filter(Boolean)
      .join("\n");
    try {
      await navigator.clipboard.writeText(request);
      setDone(true);
    } catch {
      setSubmitError(
        "복사하지 못했어요. 입력한 내용을 운영 담당자에게 직접 전달해 주세요.",
      );
    } finally {
      setSubmitting(false);
    }
  }
  return (
    <main className={`${styles.page} ${s.page} ${ui.page}`}>
      <DetailHeader
        href={back}
        backLabel="뒤로 가기"
        title="로그인 번호 변경 요청"
      />
      <div className={ui.summary}>
        <Icon name="phone" />
        <div>
          <h2>운영팀 확인 후 변경</h2>
          <p>
            요청 내용을 복사해 운영 담당자에게 보내 주세요. 변경 전까지는 기존
            번호로 로그인해 주세요.
          </p>
        </div>
      </div>
      <form
        className={ui.form}
        onSubmit={handleSubmit}
        noValidate
        onChange={() => {
          setDone(false);
          setSubmitError(null);
        }}
      >
        <div className={styles.field}>
          <label className={styles.label} htmlFor="new-phone">
            새 휴대전화번호
          </label>
          <input
            id="new-phone"
            className={styles.input}
            type="tel"
            inputMode="numeric"
            autoComplete="tel"
            placeholder="010-0000-0000"
            value={formatPhone(newPhone)}
            onChange={(e) => {
              setNewPhone(normalizePhone(e.target.value));
              setPhoneError(null);
            }}
            aria-invalid={phoneError ? true : undefined}
            aria-describedby={phoneError ? "new-phone-error" : undefined}
          />
          {phoneError && (
            <p id="new-phone-error" className={styles.error} role="alert">
              {phoneError}
            </p>
          )}
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="business-check">
            업체 확인 정보
          </label>
          <input
            id="business-check"
            className={styles.input}
            placeholder="업체명 또는 기존 번호"
            value={businessName}
            onChange={(e) => {
              setBusinessName(e.target.value);
              setBusinessError(null);
            }}
            aria-invalid={businessError ? true : undefined}
            aria-describedby={
              businessError ? "business-check-error" : undefined
            }
          />
          {businessError && (
            <p id="business-check-error" className={styles.error} role="alert">
              {businessError}
            </p>
          )}
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="change-memo">
            요청 사항 (선택)
          </label>
          <textarea
            id="change-memo"
            className={ui.textarea}
            placeholder="예: 휴대폰을 바꿔서 번호가 달라졌어요."
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
          />
        </div>

        <footer className={ui.footer}>
          {done && (
            <p role="status">
              복사했어요. 운영 담당자에게 붙여 넣어 보내 주세요.
            </p>
          )}
          {submitError && (
            <p className={styles.error} role="alert">
              {submitError}
            </p>
          )}

          <Link href={back}>취소</Link>
          <button
            type="submit"
            disabled={submitting || !businessName.trim() || !newPhone}
          >
            {submitting ? "복사 중…" : "변경 요청 복사"}
          </button>
        </footer>
      </form>
    </main>
  );
}
