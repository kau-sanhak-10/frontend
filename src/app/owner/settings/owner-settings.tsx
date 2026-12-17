"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { ApiError } from "@/lib/api";
import { getOwnerMe } from "@/lib/owner-auth/api";
import {
  clearSession,
  getSessionSnapshot,
  snapshotToState,
} from "@/lib/owner-auth/session";
import {
  getBookingSettings,
  getBusiness,
  getServiceAreas,
  getWorkTypes,
  saveOwnerSettingsSection,
  searchOwnerLocation,
} from "@/lib/owner-settings-api";
import {
  autoBookingSetupMessage,
  type SettingsData,
  type SettingsSection,
} from "@/lib/owner-settings";
import type { LoadResult } from "@/lib/owner-inquiries/types";
import { OwnerGate } from "../_components/owner-gate";
import { StatusPanel } from "../_components/status-panel";
import { useLoad } from "../_components/use-load";
import common from "../_components/owner-auth.module.css";
import { Chevron } from "../_components/inquiry-icon";
import SettingsForm from "./settings-form";

export default function OwnerSettings() {
  return (
    <OwnerGate screenName="업체 설정">
      {({ source }) =>
        source.kind === "live" ? (
          <LiveSettings key={source.token} token={source.token} />
        ) : (
          <SettingsStatus title="실제 업체 계정으로 로그인해 주세요.">
            <Link href="/owner/login">로그인하러 가기</Link>
          </SettingsStatus>
        )
      }
    </OwnerGate>
  );
}

function SettingsStatus({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <main className={common.page}>
      <header className={common.header}>
        <Link
          href="/owner/business"
          className={common.backLink}
          aria-label="업체 운영으로"
        >
          <Chevron back />
        </Link>
        <h1 className={common.headerTitle}>업체 설정</h1>
      </header>
      <StatusPanel title={title} body="확인된 업체 정보만 보여드려요.">
        {children}
      </StatusPanel>
    </main>
  );
}

export function currentSessionMatches(token: string) {
  const current = snapshotToState(getSessionSnapshot());
  return current.status === "active" && current.session.accessToken === token;
}

export function useOwnerSettings(token: string | null) {
  const router = useRouter();
  const expire = useCallback(() => {
    if (!token || !currentSessionMatches(token)) return;
    clearSession();
    router.replace("/owner/login?reason=expired");
  }, [token, router]);
  const load = useCallback(async (): Promise<LoadResult<SettingsData>> => {
    if (!token) return { ok: false, code: "LOAD_FAILED" };
    const signal = AbortSignal.timeout(8000);
    try {
      const [business, booking, work, regions, me] = await Promise.all([
        getBusiness(token, signal),
        getBookingSettings(token, signal),
        getWorkTypes(token, signal),
        getServiceAreas(token, signal),
        getOwnerMe(token, signal),
      ]);
      return {
        ok: true,
        data: {
          business,
          booking,
          workTypes: work.workTypes,
          serviceAreas: regions.serviceAreas,
          intakePaused: me.intakePaused,
        },
      };
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) expire();
      return { ok: false, code: "LOAD_FAILED" };
    }
  }, [token, expire]);
  const { result, reload } = useLoad(load);

  async function save(
    section: SettingsSection,
    draft: SettingsData,
    saved: SettingsData,
  ) {
    if (!token || !currentSessionMatches(token))
      throw new Error("로그인 상태가 바뀌었어요. 다시 로그인해 주세요.");
    try {
      return await saveOwnerSettingsSection(
        token,
        section,
        saved,
        draft,
        AbortSignal.timeout(8000),
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) expire();
      if (error instanceof ApiError && error.status === 403)
        throw new Error("이 업체의 설정을 변경할 권한이 없어요.");
      if (
        error instanceof ApiError &&
        error.code === "AUTO_BOOKING_SETUP_INCOMPLETE"
      )
        throw new Error(
          autoBookingSetupMessage(error.result, section === "intake"),
        );
      if (
        error instanceof ApiError &&
        error.code === "LUNCH_OUTSIDE_BUSINESS_HOURS"
      )
        throw new Error("점심시간이 영업시간 안에 있는지 확인해 주세요.");
      throw new Error("저장 결과를 확인하지 못했어요. 입력은 남겨 뒀어요.");
    }
  }

  return { result, load, reload, save, expire };
}

function LiveSettings({ token }: { token: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const { result, load, reload, save, expire } = useOwnerSettings(token);
  const section = params.get("section");
  if (result?.ok)
    return (
      <SettingsForm
        key={section}
        token={token}
        expire={expire}
        initialSection={
          section === "intake" ||
          section === "hours" ||
          section === "business" ||
          section === "work" ||
          section === "regions"
            ? section
            : null
        }
        onBack={
          params.get("from") === "business"
            ? () => router.replace("/owner/business")
            : undefined
        }
        initialData={result.data}
        onSave={save}
        onSearchLocation={async (kind, input, signal) => {
          if (!currentSessionMatches(token))
            throw new Error("다시 로그인해 주세요.");
          try {
            return await searchOwnerLocation(token, kind, input, signal);
          } catch (error) {
            if (error instanceof ApiError && error.status === 401) expire();
            throw error;
          }
        }}
        onReload={async () => {
          const current = await load();
          if (!current.ok) throw new Error("업체 설정을 다시 확인해 주세요.");
          return current.data;
        }}
      />
    );
  return (
    <SettingsStatus
      title={
        result
          ? "업체 설정을 불러오지 못했어요."
          : "업체 설정을 불러오고 있어요…"
      }
    >
      {result && (
        <button
          type="button"
          className={common.button}
          onClick={() => void reload()}
        >
          다시 시도
        </button>
      )}
    </SettingsStatus>
  );
}
