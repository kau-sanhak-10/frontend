"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSyncExternalStore } from "react";
import { intakeStatusCopy } from "@/lib/customer-intake";
import styles from "../entry.module.css";

function hasPreviousPage() {
  const { navigation } = window as Window & {
    navigation?: { canGoBack: boolean };
  };
  // canGoBack은 다른 출처의 이전 페이지를 제외하고, length는 앞으로 갈 기록도 센다.
  return (
    navigation?.canGoBack === true ||
    (document.referrer !== "" && window.history.length > 1)
  );
}

export default function LinkGuide({ invalid = false }: { invalid?: boolean }) {
  const router = useRouter();
  const canGoBack = useSyncExternalStore(
    () => () => {},
    hasPreviousPage,
    () => false,
  );

  return (
    <main className={styles.guide}>
      <Link href="/" aria-label="일로 홈">
        <Image
          src="/owner/common/ilro-wordmark.svg"
          alt="일로"
          width={50}
          height={32}
        />
      </Link>
      <div className={styles.message}>
        <Image src="/customer/deokgu.png" alt="" width={120} height={180} />
        <h1>
          {invalid
            ? intakeStatusCopy.invalid.title
            : "접수 링크를 확인해 주세요"}
        </h1>
        <p>
          일로는 업체별 전용 링크로 접수해요.
          <br />
          {invalid
            ? intakeStatusCopy.invalid.description
            : "사장님이 보내 주신 링크를 다시 열어 주세요."}
        </p>
        <p>링크가 없다면 업체에 새 링크를 요청해 주세요.</p>
        {canGoBack ? (
          <button
            type="button"
            className={styles.action}
            onClick={() => router.back()}
          >
            이전 화면으로 돌아가기
          </button>
        ) : (
          <Link className={styles.action} href="/" replace>
            일로 홈으로 가기
          </Link>
        )}
      </div>
    </main>
  );
}
