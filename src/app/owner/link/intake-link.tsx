"use client";

import { DetailHeader, Icon, Row } from "../business/controls";
import ui from "../settings/settings.module.css";
import s from "../business/business.module.css";
import ProfilePhoto from "../business/profile-photo";
import { useCallback, useState } from "react";
import { OwnerGate } from "../_components/owner-gate";
import { StatusPanel } from "../_components/status-panel";
import { useLoad } from "../_components/use-load";
import auth from "../_components/owner-auth.module.css";
import styles from "../_components/owner-inquiries.module.css";
import {
  loadIntakeLink,
  type InquirySource,
} from "@/lib/owner-inquiries/source";
import {
  browserShareTools,
  copyLink,
  shareLink,
  type ShareOutcome,
} from "@/lib/owner-inquiries/share";
import type { IntakeLink } from "@/lib/owner-inquiries/types";

/** 우리 업체 문의 링크 (피그마 B16). QR은 10/30 회의에서 제외했습니다. */
export function IntakeLinkScreen({ business }: { business: boolean }) {
  return (
    <OwnerGate screenName="문의 링크">
      {({ source }) => <IntakeLinkBody source={source} business={business} />}
    </OwnerGate>
  );
}

const OUTCOME_MESSAGE: Record<ShareOutcome, string | null> = {
  COPIED: "링크를 복사했어요. 문자나 카카오톡에 붙여 넣어 보내 주세요.",
  SHARED: "링크를 보냈어요.",
  CANCELLED: null,
  FAILED: "복사하지 못했어요. 주소를 길게 눌러 직접 복사해 주세요.",
};

function IntakeLinkBody({
  source,
  business,
}: {
  source: InquirySource;
  business: boolean;
}) {
  return (
    <main className={`${auth.page} ${s.page} ${ui.page}`}>
      <DetailHeader
        title="고객 문의 링크"
        href={business ? "/owner/business" : "/owner"}
        backLabel={business ? "업체 운영으로" : "홈으로 돌아가기"}
      />
      <IntakeLinkContent source={source} />
    </main>
  );
}
function IntakeLinkContent({ source }: { source: InquirySource }) {
  const fetcher = useCallback(() => loadIntakeLink(source), [source]);
  const { result, reload } = useLoad(fetcher);
  return result === null ? (
    <div aria-busy="true" className={styles.skeletonCard}>
      <span className={styles.srOnly}>문의 링크를 불러오는 중이에요.</span>
      <span className={`${styles.skeleton} ${styles.skeletonShort}`} />
      <span className={styles.skeleton} />
      <span className={`${styles.skeleton} ${styles.skeletonMid}`} />
    </div>
  ) : !result.ok || result.data.status === "ERROR" ? (
    <StatusPanel
      tone="error"
      title="문의 링크를 불러오지 못했어요."
      body={"잠시 후 다시 시도해 주세요.\n계속 안 되면 운영팀에 알려 주세요."}
    >
      <button
        type="button"
        className={`${auth.button} ${auth.secondary} ${auth.full}`}
        onClick={() => void reload()}
      >
        다시 시도
      </button>
    </StatusPanel>
  ) : result.data.status === "NOT_ISSUED" ? (
    <StatusPanel
      title="아직 문의 링크가 없어요."
      body={
        "운영팀이 업체 연결을 마치면 이곳에 링크가 생겨요.\n운영 확인이 필요해요."
      }
    />
  ) : (
    <ReadyLink
      link={result.data}
      token={source.kind === "live" ? source.token : null}
    />
  );
}
type ReadyIntakeLink = Extract<IntakeLink, { status: "READY" }>;

function ReadyLink({
  link,
  token,
}: {
  link: ReadyIntakeLink;
  token: string | null;
}) {
  const [outcome, setOutcome] = useState<ShareOutcome | null>(null);

  async function onCopy(url: string) {
    setOutcome(await copyLink(url, browserShareTools()));
  }

  async function onShare(url: string, businessName: string) {
    setOutcome(await shareLink(url, businessName, browserShareTools()));
  }

  const message = outcome ? OUTCOME_MESSAGE[outcome] : null;

  return (
    <div className={ui.linkBox}>
      <ProfilePhoto mode="view" token={token} />
      <h2>{link.businessName}</h2>
      <p>고객이 사진과 증상을 남길 수 있는 접수 링크예요.</p>
      <p className={ui.url}>{link.url}</p>
      {link.isExample && (
        <p>예시 링크예요. 실제 문의 링크가 발급되면 사용할 수 있어요.</p>
      )}
      <button
        className={ui.primary}
        type="button"
        disabled={link.isExample}
        onClick={() => void onCopy(link.url)}
      >
        <Icon name="copy" />
        링크 복사
      </button>
      <button
        className={ui.secondary}
        type="button"
        disabled={link.isExample}
        onClick={() => void onShare(link.url, link.businessName)}
      >
        <Icon name="send" />
        링크 공유
      </button>
      <p role="status">{message}</p>
      {link.isExample ? (
        <button className={ui.secondary} type="button" disabled>
          <Icon name="outside" />
          고객 접수 화면 열기
        </button>
      ) : (
        <>
          <Row icon="outside" name="고객 접수 화면 열기" href={link.url} />
          <p>이 화면에서 상담을 시작하면 실제 문의가 접수돼요.</p>
        </>
      )}
    </div>
  );
}
