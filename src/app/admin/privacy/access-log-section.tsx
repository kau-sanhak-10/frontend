"use client";

// 고객정보 접근 기록 (O-09 · 명세 5.9)
// 누가 언제 어떤 고객정보를 보고·고치고·지웠는지 최근 것부터 봅니다.
// 전화번호·주소·대화 원문은 담기지 않아요. 기록을 읽지 못하면 '0건'이 아니라 오류로 보여 줍니다.
import { useCallback, useId, useState } from "react";
import { useAdminLoad } from "../_components/use-admin-load";
import admin from "../_components/admin.module.css";
import auth from "../../owner/_components/owner-auth.module.css";
import { ADMIN_ERROR_MESSAGE } from "@/lib/admin/rules";
import {
  ACTION_LABEL,
  ACTOR_LABEL,
  PRIVACY_ERROR_MESSAGE,
  RESULT_LABEL,
  TARGET_LABEL,
  TARGET_OPTIONS,
  rangeError,
  type AccessLogFilter,
  type PrivacyErrorCode,
} from "@/lib/admin/privacy";
import type { AdminSession } from "@/lib/admin/session";
import { loadAccessLogs } from "@/lib/admin/source";

const time = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const errorText = (code: PrivacyErrorCode) =>
  PRIVACY_ERROR_MESSAGE[code] ??
  ADMIN_ERROR_MESSAGE[code as keyof typeof ADMIN_ERROR_MESSAGE] ??
  "불러오지 못했어요. 잠시 후 다시 시도해 주세요.";

export function AccessLogSection({ session }: { session: AdminSession }) {
  const uid = useId();
  const [form, setForm] = useState<AccessLogFilter>({});
  const [filter, setFilter] = useState<AccessLogFilter>({});
  const [formError, setFormError] = useState<string | null>(null);

  const fetcher = useCallback(
    () => loadAccessLogs(session, filter),
    [session, filter],
  );
  const { result, reload } = useAdminLoad(fetcher);

  function search(e: React.FormEvent) {
    e.preventDefault();
    const err = rangeError(form.from, form.to);
    if (err) return setFormError(err);
    if (form.targetId && !/^\d+$/.test(form.targetId.trim()))
      return setFormError("대상 번호는 숫자만 적어 주세요.");
    setFormError(null);
    setFilter({ ...form, page: 0 });
  }

  const set = (k: keyof AccessLogFilter) => (v: string) =>
    setForm((f) => ({ ...f, [k]: v }));

  return (
    <section className={auth.section} aria-labelledby={`${uid}-t`}>
      <h2 id={`${uid}-t`} className={auth.sectionTitle}>
        고객정보 접근 기록
      </h2>
      <p className={auth.info}>
        한 번에 31일까지 볼 수 있어요. 기간을 비우면 오늘까지 7일을 보여줘요.
        조회한 사실도 기록에 남아요.
      </p>

      <form className={auth.form} onSubmit={search} noValidate>
        <div className={admin.twoCol}>
          <label className={auth.field}>
            <span className={auth.label}>시작일</span>
            <input
              type="date"
              className={auth.input}
              value={form.from ?? ""}
              onChange={(e) => set("from")(e.target.value)}
            />
          </label>
          <label className={auth.field}>
            <span className={auth.label}>종료일</span>
            <input
              type="date"
              className={auth.input}
              value={form.to ?? ""}
              onChange={(e) => set("to")(e.target.value)}
            />
          </label>
        </div>
        <div className={admin.twoCol}>
          <label className={auth.field}>
            <span className={auth.label}>대상</span>
            <select
              className={admin.select}
              value={form.targetType ?? ""}
              onChange={(e) => set("targetType")(e.target.value)}
            >
              {TARGET_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className={auth.field}>
            <span className={auth.label}>대상 번호 (선택)</span>
            <input
              className={auth.input}
              inputMode="numeric"
              placeholder="예: 101"
              value={form.targetId ?? ""}
              onChange={(e) => set("targetId")(e.target.value)}
            />
          </label>
        </div>
        {formError && (
          <p className={auth.error} role="alert">
            {formError}
          </p>
        )}
        <button
          type="submit"
          className={`${auth.button} ${auth.secondary} ${auth.full}`}
        >
          조회
        </button>
      </form>

      {result === null ? (
        <p className={auth.hint} aria-live="polite">
          접근 기록을 불러오는 중이에요…
        </p>
      ) : !result.ok ? (
        <div className={admin.failBox} role="alert">
          <p>{errorText(result.code)}</p>
          <button
            type="button"
            className={`${auth.button} ${auth.secondary} ${auth.small}`}
            onClick={() => void reload()}
          >
            다시 불러오기
          </button>
        </div>
      ) : (
        <>
          {result.data.truncated && (
            <p className={admin.failBox} role="status">
              기록이 너무 많아 일부만 읽었어요. 기간이나 대상을 좁혀 다시 조회해
              주세요.
            </p>
          )}
          {result.data.items.length === 0 ? (
            <p className={auth.info}>이 조건에 맞는 접근 기록이 없어요.</p>
          ) : (
            <ul className={admin.logList}>
              {result.data.items.map((i, n) => (
                <li key={`${i.at}-${n}`} className={admin.logItem}>
                  <span className={admin.logTime}>{time.format(i.at)}</span>
                  <span>
                    {ACTOR_LABEL[i.actorType] ?? i.actorType}
                    {i.actorId ? ` ${i.actorId}` : ""} ·{" "}
                    {TARGET_LABEL[i.targetType] ?? i.targetType}
                    {i.targetId ? ` ${i.targetId}` : ""}{" "}
                    {ACTION_LABEL[i.action] ?? i.action}
                  </span>
                  <span
                    className={
                      i.result === "SUCCESS" ? admin.logOk : admin.logFail
                    }
                  >
                    {RESULT_LABEL[i.result] ?? i.result}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {result.data.totalPages > 1 && (
            <div className={admin.pager}>
              <button
                type="button"
                className={`${auth.button} ${auth.secondary} ${auth.small}`}
                disabled={result.data.page === 0}
                onClick={() =>
                  setFilter((f) => ({ ...f, page: (f.page ?? 0) - 1 }))
                }
              >
                이전
              </button>
              <span>
                {result.data.page + 1} / {result.data.totalPages}
              </span>
              <button
                type="button"
                className={`${auth.button} ${auth.secondary} ${auth.small}`}
                disabled={result.data.isLast}
                onClick={() =>
                  setFilter((f) => ({ ...f, page: (f.page ?? 0) + 1 }))
                }
              >
                다음
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
