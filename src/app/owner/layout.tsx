"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import styles from "./_components/owner-auth.module.css";

export default function OwnerLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [showNotice, setShowNotice] = useState(false);

  useEffect(() => {
    const worker = navigator.serviceWorker;
    if (!worker) return;
    function notify(event: MessageEvent) {
      if (event.data === "ilro:owner-push-click") setShowNotice(true);
    }
    worker.addEventListener("message", notify);
    return () => worker.removeEventListener("message", notify);
  }, []);

  return (
    <div className={styles.owner}>
      {showNotice && (
        <div className={styles.previewNotice}>
          <span role="status">
            새 업무 알림이 있어요. 작성 중이면 먼저 저장해 주세요.
          </span>{" "}
          <button
            type="button"
            className={`${styles.button} ${styles.secondary} ${styles.small}`}
            onClick={() => {
              setShowNotice(false);
              if (window.location.pathname === "/owner/notifications")
                window.location.reload();
              else router.push("/owner/notifications");
            }}
          >
            알림 보기
          </button>{" "}
          <button type="button" onClick={() => setShowNotice(false)}>
            닫기
          </button>
        </div>
      )}
      {children}
    </div>
  );
}
