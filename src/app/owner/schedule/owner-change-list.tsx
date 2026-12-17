"use client";

import { useCallback } from "react";
import {
  ownerScheduleRequest,
  scheduleClock,
  scheduleDate,
  type ScheduleItem,
} from "@/lib/owner-schedule-api";
import type { LoadResult } from "@/lib/owner-inquiries/types";
import { useLoad } from "../_components/use-load";
import auth from "../_components/owner-auth.module.css";
import styles from "./schedule.module.css";

const labels = {
  REQUESTED: "고객 변경 요청",
  PROPOSED: "고객 수락 대기",
  ACCEPTED: "고객 수락 · 서버 확인 중",
  APPLIED: "변경 확정",
  REJECTED: "고객 거절",
  EXPIRED: "제안 만료",
  FAILED: "변경 실패",
  CLOSED: "변경 요청 종료",
} as const;

export type Change = {
  changeId: number;
  reservationId: number;
  status: keyof typeof labels;
  customerName: string | null;
  requestNote: string | null;
  prevStartAt: string;
  prevEndAt: string;
  prevAddress: string | null;
  proposedStartAt: string | null;
  proposedAddress: string | null;
  addressChangeApplied: boolean;
  expiresAt: string | null;
};

export function getOwnerChanges(
  token: string,
  signal?: AbortSignal,
  status = Object.keys(labels).join(","),
) {
  return ownerScheduleRequest<{ changes: Change[] }>(
    token,
    `change-requests?status=${status}`,
    { signal },
  );
}

function when(value: string | null) {
  const time = Date.parse(value ?? "");
  return Number.isFinite(time)
    ? `${scheduleDate(time)} ${scheduleClock(time)}`
    : "";
}

export function OwnerChangeList({
  token,
  open,
  onError,
}: {
  token: string;
  open: (item: ScheduleItem, expectedChangeId: number) => void;
  onError: (error: unknown) => void;
}) {
  const load = useCallback(async (): Promise<LoadResult<Change[]>> => {
    try {
      const { changes } = await getOwnerChanges(token);
      if (
        !Array.isArray(changes) ||
        changes.some(
          (change) =>
            !Object.hasOwn(labels, change.status) ||
            !Number.isSafeInteger(change.changeId) ||
            change.changeId < 1 ||
            !Number.isSafeInteger(change.reservationId) ||
            change.reservationId < 1 ||
            !when(change.prevStartAt) ||
            !when(change.prevEndAt),
        )
      )
        throw new Error("변경 요청 형식이 달라요.");
      return { ok: true, data: changes };
    } catch (error) {
      onError(error);
      return { ok: false, code: "LOAD_FAILED" };
    }
  }, [token, onError]);
  const { result, loadedAt, reload } = useLoad(load);

  const groups = { "진행 중": [] as Change[], "지난 이력": [] as Change[] };
  if (result?.ok)
    for (const change of result.data) {
      const status =
        change.status === "PROPOSED" &&
        Date.parse(change.expiresAt ?? "") <= loadedAt
          ? "EXPIRED"
          : change.status;
      const active =
        status === "REQUESTED" ||
        status === "PROPOSED" ||
        status === "ACCEPTED";
      groups[active ? "진행 중" : "지난 이력"].push({ ...change, status });
    }

  return (
    <section className={auth.section} aria-label="예약 변경 이력">
      <p className={auth.hint}>
        예약 변경은 고객이 제안을 수락하고 서버 검증이 끝난 뒤 확정돼요. 취소된
        방문은 일정에서 확인할 수 있어요.
      </p>
      <button
        type="button"
        className={styles.secondary}
        disabled={result === null}
        onClick={() => void reload()}
      >
        변경 이력 새로고침
      </button>
      {!result ? (
        <p role="status">변경 요청을 불러오고 있어요.</p>
      ) : !result.ok ? (
        <p role="alert">변경 요청을 불러오지 못했어요. 다시 조회해 주세요.</p>
      ) : !result.data.length ? (
        <p>아직 예약 변경 요청이 없어요.</p>
      ) : (
        Object.entries(groups).map(
          ([label, entries]) =>
            entries.length > 0 && (
              <div className={styles.history} key={label}>
                <h2>{label}</h2>
                {entries.map((change) => {
                  const status = change.status;
                  const name = change.customerName || "고객";
                  return (
                    <article key={change.changeId}>
                      <h3 className={auth.sectionTitle}>
                        {name} · {labels[status]}
                      </h3>
                      <p className={auth.hint}>
                        기존 예약 · {when(change.prevStartAt)}
                        {change.prevAddress ? ` · ${change.prevAddress}` : ""}
                      </p>
                      {change.requestNote && (
                        <p
                          className={auth.info}
                          style={{
                            whiteSpace: "pre-wrap",
                            overflowWrap: "anywhere",
                          }}
                        >
                          고객 희망 일정·사유: {change.requestNote}
                        </p>
                      )}
                      {change.proposedAddress && (
                        <p className={auth.hint}>
                          {change.addressChangeApplied
                            ? "제안에 반영된 주소"
                            : "고객 요청 주소"}{" "}
                          · {change.proposedAddress}
                        </p>
                      )}
                      {when(change.proposedStartAt) && (
                        <p className={auth.hint}>
                          {status === "APPLIED" ? "새 예약" : "제안 시간"} ·{" "}
                          {when(change.proposedStartAt)}
                        </p>
                      )}
                      {(status === "PROPOSED" || status === "EXPIRED") &&
                        when(change.expiresAt) && (
                          <p className={auth.hint}>
                            수락 기한 · {when(change.expiresAt)}
                          </p>
                        )}
                      {status === "REQUESTED" && (
                        <button
                          type="button"
                          className={styles.secondary}
                          onClick={() =>
                            open(
                              {
                                id: `reservation-${change.reservationId}`,
                                serverId: change.reservationId,
                                kind: "visit",
                                name,
                                title: "방문 예약",
                                status: "변경 요청",
                                startAt: Date.parse(change.prevStartAt),
                                endAt: Date.parse(change.prevEndAt),
                              },
                              change.changeId,
                            )
                          }
                        >
                          새 시간 제안하기
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>
            ),
        )
      )}
    </section>
  );
}
