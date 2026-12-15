"use client";

// 개인정보 처리·접근 이력 (FE-21 · O-09)
// 최고 운영자만 문의 단위로 개인정보를 지우고, 고객정보 접근 기록을 봅니다.
// 지우기 전에 근거와 영향(무엇이 지워지고 무엇이 남는지)을 한 번 더 확인합니다.
import Link from "next/link";
import { AdminBar, AdminGate } from "../_components/admin-gate";
import admin from "../_components/admin.module.css";
import auth from "../../owner/_components/owner-auth.module.css";
import { AccessLogSection } from "./access-log-section";
import { DeletionSection } from "./deletion-section";

export function AdminPrivacy() {
  return (
    <AdminGate>
      {(session) => (
        <main className={auth.page}>
          <AdminBar session={session} />
          <header>
            <Link href="/admin" className={admin.sideLink}>
              ‹ 업체 관리
            </Link>
            <h1 className={auth.headerTitle}>개인정보 처리</h1>
          </header>
          {session.role !== "SUPER" ? (
            <p className={admin.failBox} role="status">
              개인정보 삭제와 접근 기록은 최고 운영자만 볼 수 있어요. 처리가
              필요하면 최고 운영자에게 요청해 주세요.
            </p>
          ) : (
            <>
              <DeletionSection session={session} />
              <AccessLogSection session={session} />
            </>
          )}
        </main>
      )}
    </AdminGate>
  );
}
