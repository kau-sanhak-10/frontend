"use client";

import type { InquirySource } from "@/lib/owner-inquiries/source";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import { OwnerGate } from "../../../_components/owner-gate";
import {
  OwnerPhoto,
  PhotoRefreshContext,
} from "../../../_components/owner-photo";
import auth from "../../../_components/owner-auth.module.css";
import styles from "../../../_components/owner-inquiries.module.css";
import { DetailError, DetailSkeleton } from "../detail-states";
import { useInquiryDetail } from "../use-inquiry-detail";
import { HandlingPanel } from "./handling-panel";
import {
  formatReceivedAt,
  formatVisitRange,
} from "@/lib/owner-inquiries/format";
import type { InquiryDetail } from "@/lib/owner-inquiries/types";

const SENDER_LABEL = { CUSTOMER: "고객", DUKGU: "덕구", OWNER: "사장님" };

/** B04 · 고객과 대화 + 직접 응대·답장·덕구 재개·문의 종료 (FE-10) */
export function InquiryChatView({ inquiryId }: { inquiryId: string }) {
  return (
    <OwnerGate screenName="고객과 대화">
      {({ source, session }) => (
        <ChatBody
          source={source}
          inquiryId={inquiryId}
          businessName={session.businessName}
        />
      )}
    </OwnerGate>
  );
}

function ChatBody({
  source,
  inquiryId,
  businessName,
}: {
  source: InquirySource;
  inquiryId: string;
  businessName: string;
}) {
  const { result, loadedAt, reload, refresh } = useInquiryDetail(
    source,
    inquiryId,
  );
  const feed = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const last = result?.ok ? result.data.messages.at(-1) : undefined;
  useEffect(() => {
    const list = feed.current;
    if (list && (follow.current || last?.from === "OWNER"))
      list.scrollTop = list.scrollHeight;
  }, [last?.id, last?.from]);

  return (
    <main className={`${auth.page} ${styles.ownerDetail}`}>
      <header className={styles.detailHeader}>
        <Link
          href={`/owner/inquiries/${inquiryId}`}
          className={auth.backLink}
          aria-label="접수 상세로 돌아가기"
        >
          ‹
        </Link>
        <h1 className={auth.headerTitle}>고객과 대화</h1>
        {result?.ok ? (
          <Link
            href={`/owner/inquiries/${inquiryId}`}
            className={styles.headerAction}
          >
            접수
          </Link>
        ) : null}
        {result?.ok ? <PhoneMenu inquiry={result.data} /> : null}
      </header>

      {result === null ? (
        <DetailSkeleton />
      ) : !result.ok ? (
        <DetailError code={result.code} onRetry={() => void reload()} />
      ) : (
        <PhotoRefreshContext.Provider value={() => void refresh()}>
          <ChatStatus
            inquiry={result.data}
            businessName={businessName}
            now={loadedAt}
            live={source.kind === "live"}
          />
          <div
            className={styles.chatFeed}
            ref={feed}
            onScroll={({ currentTarget: el }) => {
              follow.current =
                el.scrollHeight - el.clientHeight - el.scrollTop < 64;
            }}
          >
            <HandoffNote inquiry={result.data} />
            <MessageList inquiry={result.data} now={loadedAt} />
          </div>
          {/* 대화 아래 고정: 직접 응대하기 또는 답장 입력칸 한 줄 */}
          <HandlingPanel
            source={source}
            inquiry={result.data}
            now={loadedAt}
            refresh={refresh}
          />
        </PhotoRefreshContext.Provider>
      )}
    </main>
  );
}

/**
 * 머리의 전화 버튼. 고객 화면(덕구와 상담)과 같은 자리·모양으로 둡니다.
 * 고객 번호는 고객이 전화 회신을 요청했을 때만 받아요.
 */
function PhoneMenu({ inquiry }: { inquiry: InquiryDetail }) {
  const menuId = useId();
  const phone =
    inquiry.activeHandoff?.type === "CALLBACK"
      ? inquiry.activeHandoff.phone
      : undefined;
  return (
    <>
      <button
        type="button"
        className={styles.phoneButton}
        aria-label="전화 메뉴"
        popoverTarget={menuId}
      >
        <Image src="/owner/common/phone.svg" width={22} height={22} alt="" />
      </button>
      <div id={menuId} className={styles.phoneMenu} popover="auto">
        {phone ? (
          <a href={`tel:${phone}`}>고객에게 전화하기 · {phone}</a>
        ) : (
          <p>고객이 전화 회신을 요청하면 여기서 바로 전화할 수 있어요.</p>
        )}
      </div>
    </>
  );
}

/**
 * 지금 누가 응대하는지 (B-15·C-10)
 * 고객 화면의 '덕구 · ○○업체 AI 접수 도우미' 줄과 같은 모양으로,
 * 사장님이 직접 응대하면 덕구 대신 사장님으로 바뀝니다.
 */
function ChatStatus({
  inquiry,
  businessName,
  now,
  live,
}: {
  inquiry: InquiryDetail;
  businessName: string;
  now: number;
  live: boolean;
}) {
  const visit =
    !inquiry.closed && inquiry.reservation?.status === "CONFIRMED"
      ? inquiry.reservation
      : null;
  if (visit)
    return (
      <div className={styles.persona}>
        <div>
          <strong>방문 예약</strong>
          <p className={styles.cardNote}>
            {formatVisitRange(visit.startAt, visit.endAt, now)}
          </p>
        </div>
        {live && visit.id && visit.startAt > now && (
          <Link
            className={`${styles.headerAction} ${styles.headerActionOutlined}`}
            href={`/owner/schedule?change=${visit.id}`}
          >
            변경 시간 제안
          </Link>
        )}
      </div>
    );
  const byOwner = !inquiry.closed && inquiry.handler === "OWNER";
  const name = inquiry.closed
    ? "종료된 문의"
    : byOwner
      ? "사장님이 응대 중"
      : inquiry.status === "OWNER_CHECK"
        ? "덕구가 접수를 멈췄어요"
        : "덕구가 응대 중";
  const caption = inquiry.closed
    ? "대화 기록은 그대로 남아 있어요."
    : byOwner
      ? "덕구의 자동 답변·예약이 멈춰 있어요."
      : inquiry.status === "OWNER_CHECK"
        ? "사장님 확인이 필요해요."
        : `${businessName} AI 접수 도우미`;

  return (
    <div className={styles.persona} role="status">
      <span className={styles.personaAvatar}>
        {byOwner ? (
          <Image
            src="/owner/common/shop-active.svg"
            width={23}
            height={23}
            alt=""
          />
        ) : (
          <Image src="/customer/deokgu.png" width={27} height={34} alt="" />
        )}
      </span>
      <div>
        <strong>{name}</strong>
        <p className={styles.cardNote}>{caption}</p>
      </div>
    </div>
  );
}

function HandoffNote({ inquiry }: { inquiry: InquiryDetail }) {
  const handoff = inquiry.activeHandoff;
  return handoff ? (
    <p className={styles.handoffNote} role="status">
      {handoff.type === "CALLBACK" ? (
        <>
          고객이 전화 회신을 요청했어요
          {handoff.name ? ` · ${handoff.name}` : ""}
          {handoff.phone ? (
            <>
              {" · "}
              <a href={`tel:${handoff.phone}`}>{handoff.phone}</a>
            </>
          ) : null}
        </>
      ) : handoff.status === "WAITING" ? (
        "고객이 사장님과 직접 상담을 요청했어요."
      ) : (
        "고객의 직접 상담 요청을 처리하고 있어요."
      )}
    </p>
  ) : null;
}

function MessageList({
  inquiry,
  now,
}: {
  inquiry: InquiryDetail;
  now: number;
}) {
  const photoById = new Map(inquiry.photos.map((p) => [p.id, p]));

  return (
    <ol className={styles.messages} aria-label="대화 내용">
      {inquiry.messages.map((m, i) => {
        const previous = inquiry.messages[i - 1];
        const continued =
          previous?.from === m.from && m.sentAt - previous.sentAt < 5 * 60_000;
        return (
          <li
            key={m.id}
            className={`${styles.message} ${m.from === "CUSTOMER" ? styles.fromCustomer : styles.fromUs}`}
          >
            <span className={continued ? styles.srOnly : styles.sender}>
              {SENDER_LABEL[m.from]}
            </span>
            {m.text ? (
              <p
                className={`${styles.bubble} ${m.from === "OWNER" ? styles.ownerBubble : ""}`}
              >
                {m.text}
              </p>
            ) : null}
            {m.photoIds?.map((id) => {
              const photo = photoById.get(id);
              return photo ? (
                <OwnerPhoto key={id + ":" + photo.url} photo={photo} />
              ) : (
                <p key={id} className={styles.bubble}>
                  사진을 불러오지 못했어요.
                </p>
              );
            })}
            {m.delivery === "FAILED" ? (
              <span className={styles.sendFailed}>
                전송되지 않은 메시지예요.
              </span>
            ) : m.delivery === "PENDING" ? (
              <span className={styles.cardTime}>전송 중</span>
            ) : (
              <span className={styles.cardTime}>
                {formatReceivedAt(m.sentAt, now)}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
