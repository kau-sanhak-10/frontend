"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import {
  getCustomerVisitInfo,
  requestCustomerCallback,
} from "@/lib/customer-api";
import styles from "../intake.module.css";
import ui from "./reservation.module.css";

export default function CustomerCallback({
  inquiryId,
  token,
  onSent,
  businessPhone,
  requested,
}: {
  inquiryId: number;
  token: string;
  onSent: () => void;
  businessPhone: string;
  requested: boolean;
}) {
  const menuId = useId();
  const contact = businessPhone.replace(/[\s()-]/g, "");
  const canCall = /^\+?\d{7,15}$/.test(contact);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [prefilled, setPrefilled] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
  }, [open]);

  function close() {
    dialog.current?.close();
    setOpen(false);
  }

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
        if (!controller.signal.aborted) {
          close();
          onSent();
        }
      } else {
        const { visit } = await getCustomerVisitInfo(inquiryId, token, signal);
        if (!controller.signal.aborted) {
          setName(visit.name);
          setPhone(visit.phone);
          setPrefilled(Boolean(visit.name && visit.phone));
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

  return (
    <>
      <button
        type="button"
        className={`${styles.back} ${ui.phoneButton}`}
        aria-label="전화 메뉴"
        popoverTarget={menuId}
      >
        <Image src="/owner/common/phone.svg" width={22} height={22} alt="" />
      </button>
      <div id={menuId} className={ui.phoneMenu} popover="auto">
        {canCall ? (
          <a
            href={`tel:${contact}`}
            onClick={(e) => e.currentTarget.parentElement?.hidePopover()}
          >
            업체로 전화하기
          </a>
        ) : (
          <button type="button" disabled>
            업체 전화번호 없음
          </button>
        )}
        <button
          type="button"
          popoverTarget={menuId}
          popoverTargetAction="hide"
          disabled={requested}
          onClick={() => {
            setOpen(true);
            setPrefilled(false);
            void run(false);
          }}
        >
          {requested ? "회신 요청 완료" : "전화 회신 요청"}
        </button>
      </div>
      {open && (
        <dialog
          ref={dialog}
          className={ui.callbackDialog}
          aria-labelledby="callback-title"
          onCancel={(e) => {
            e.preventDefault();
            if (!busy) close();
          }}
        >
          <div className={styles.shell}>
            <div className={styles.header}>
              <button
                type="button"
                className={styles.back}
                aria-label="이전"
                disabled={busy}
                onClick={close}
              >
                <Image src="/customer/back.svg" width={22} height={22} alt="" />
              </button>
              <h1 id="callback-title">사장님 연락받기</h1>
            </div>
            <form
              className={`${styles.content} ${ui.pageContent} ${ui.callback}`}
              onSubmit={(e) => {
                e.preventDefault();
                void run(true);
              }}
              aria-busy={busy}
            >
              <div className={ui.heading}>
                <h2>이 번호로 연락받을까요?</h2>
                <p>
                  {prefilled
                    ? "방문정보에 남긴 이름과 번호를 가져왔어요."
                    : "전화 회신을 받을 이름과 번호를 확인해 주세요."}
                </p>
              </div>
              <div className={ui.callbackFields}>
                {prefilled && (
                  <small className={ui.badge}>방문정보에서 가져옴</small>
                )}
                <label className={styles.field}>
                  <span>회신받을 이름</span>
                  <input
                    required
                    autoComplete="section-callback name"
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
                    autoComplete="section-callback tel"
                    maxLength={20}
                    value={phone}
                    disabled={busy}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </label>
              </div>
              <p className={ui.caption}>
                다른 번호로 받고 싶을 때만 바꿔 주세요. 바꿔도 방문·인증 번호는
                그대로예요.
              </p>
              {error && (
                <p className={styles.error} role="alert">
                  {error}
                </p>
              )}
              <button
                type="button"
                className={styles.textButton}
                disabled={busy}
                onClick={close}
              >
                상담으로 돌아가기
              </button>
              <div className={ui.sticky}>
                <button
                  type="submit"
                  className={styles.primary}
                  disabled={busy}
                >
                  전화 회신 요청 보내기
                </button>
              </div>
            </form>
          </div>
        </dialog>
      )}
    </>
  );
}
