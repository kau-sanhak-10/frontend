import { useCallback, useState } from "react";
import { getBookingSettings } from "@/lib/owner-settings-api";
import { workCategories, type BookingSettings } from "@/lib/owner-settings";
import { checkSchedule, MINUTE } from "@/lib/owner-inquiries/schedule";
import {
  loadOwnerSchedule,
  scheduleClock,
  scheduleDate,
  scheduleIso,
  shiftDay,
  type ScheduleDetail,
  type ScheduleItem,
} from "@/lib/owner-schedule-api";
import { useLoad } from "../_components/use-load";
import styles from "./receipt-time.module.css";

const weekday = (day: string) => new Date(day + "T00:00:00Z").getUTCDay() || 7;
const dayName = (day: string) => "월화수목금토일"[weekday(day) - 1] + "요일";
const short = (day: string) =>
  Number(day.slice(5, 7)) + "월 " + Number(day.slice(-2)) + "일";

function slots(
  day: string,
  minutes: number,
  visit: ScheduleDetail,
  settings: BookingSettings,
  items: ScheduleItem[],
  now: number,
) {
  const hours = settings.businessHours.find(
    (h) => h.dayOfWeek === weekday(day),
  );
  if (!hours?.openTime || !hours.closeTime || hours.isClosed) return [];
  const at = (clock: string) => Date.parse(scheduleIso(day, clock.slice(0, 5)));
  const other = items.filter(
    (item) =>
      item.status !== "취소" &&
      !(item.kind === "visit" && item.serverId === visit.reservationId),
  );
  const full =
    settings.maxDailyVisits !== null &&
    other.filter(
      (item) => item.kind === "visit" && scheduleDate(item.startAt) === day,
    ).length >= settings.maxDailyVisits;
  const occupied = other.map((item) => {
    const buffer = item.kind === "visit" ? settings.bufferMinutes * MINUTE : 0;
    return { startAt: item.startAt - buffer, endAt: item.endAt + buffer };
  });
  if (settings.lunchStart && settings.lunchEnd)
    occupied.push({
      startAt: at(settings.lunchStart),
      endAt: at(settings.lunchEnd),
    });
  const times = [];
  const close = at(hours.closeTime);
  for (
    let startAt = at(hours.openTime);
    startAt + minutes * MINUTE <= close;
    startAt += 30 * MINUTE
  ) {
    const disabled =
      full ||
      startAt === Date.parse(visit.startAt) ||
      checkSchedule({ startAt, endAt: startAt + minutes * MINUTE }, occupied, {
        required: true,
        now,
      }) !== "READY";
    times.push({ time: scheduleClock(startAt), disabled });
  }
  return times;
}

export function ReceiptTime({
  token,
  visit,
  day,
  start,
  pick,
  onError,
  onCancel,
  disabled,
  children,
}: {
  token: string;
  visit: ScheduleDetail;
  day: string;
  start?: string;
  pick: (day: string, time?: string) => void;
  onError: (error: unknown) => void;
  onCancel: () => void;
  disabled: boolean;
  children: React.ReactNode;
}) {
  const [halfHours, setHalfHours] = useState(false);
  const [today] = useState(() => scheduleDate(Date.now()));
  const first = day > today ? shiftDay(day, -1) : today;
  const load = useCallback(async () => {
    try {
      const [settings, items] = await Promise.all([
        getBookingSettings(token),
        loadOwnerSchedule(token, day, day),
      ]);
      return { ok: true as const, data: { day, settings, items } };
    } catch (error) {
      onError(error);
      return { ok: false as const, code: "LOAD_FAILED" as const };
    }
  }, [day, token, onError]);
  const { result, reload, loadedAt } = useLoad(load);
  const original = Date.parse(visit.startAt);
  const minutes = (Date.parse(visit.endAt) - original) / MINUTE;
  const available =
    result?.ok && result.data.day === day
      ? slots(
          day,
          minutes,
          visit,
          result.data.settings,
          result.data.items,
          loadedAt,
        )
      : null;
  const compact = available?.filter(
    (slot, i) => i % 2 === 0 || slot.time === start,
  );
  const canCollapse =
    available &&
    available.length > 9 &&
    compact?.some((slot) => !slot.disabled);
  const selected = available?.some(
    (slot) => slot.time === start && !slot.disabled,
  );

  return (
    <>
      <div className={styles.body}>
        <div className={styles.callout}>
          <div>
            방문 시간
            <b>
              {short(scheduleDate(original))} · {scheduleClock(original)}
            </b>
          </div>
          <div>
            작업 유형
            <b>
              {(visit.workCategory && workCategories[visit.workCategory]) ||
                "미정"}{" "}
              · {minutes}분
            </b>
          </div>
        </div>
        <div className={styles.date}>
          <h2>변경할 날짜</h2>
          <label>
            다른 날짜
            <input
              aria-label="다른 날짜"
              type="date"
              min={today}
              value={day}
              onChange={(e) => {
                if (e.target.value && e.target.validity.valid)
                  pick(e.target.value);
              }}
            />
          </label>
        </div>
        <div className={styles.times}>
          {[0, 1, 2].map((n) => {
            const d = shiftDay(first, n);
            return (
              <button
                key={d}
                type="button"
                aria-pressed={day === d}
                onClick={() => {
                  if (day !== d) pick(d);
                }}
              >
                {short(d)}
                <small>{dayName(d)}</small>
              </button>
            );
          })}
        </div>
        <div className={styles.date}>
          <h2>방문 가능 시간</h2>
          {canCollapse && (
            <button
              type="button"
              aria-pressed={halfHours}
              onClick={() => setHalfHours(!halfHours)}
            >
              {halfHours ? "간단히 보기" : "30분 단위"}
            </button>
          )}
        </div>
        {result && !result.ok ? (
          <p role="alert">
            일정을 불러오지 못했어요.{" "}
            <button type="button" onClick={() => void reload()}>
              다시 시도
            </button>
          </p>
        ) : !available ? (
          <p role="status">일정을 확인하고 있어요.</p>
        ) : !available.length ? (
          <p role="status">
            이날은 가능한 시간이 없어요. 다른 날짜를 선택해 주세요.
          </p>
        ) : (
          <div className={styles.times}>
            {(canCollapse && !halfHours && compact ? compact : available).map(
              ({ time, disabled }) => (
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={start === time}
                  key={time}
                  onClick={() => pick(day, time)}
                >
                  {time}
                </button>
              ),
            )}
          </div>
        )}
        {selected && (
          <div className={styles.callout} role="status">
            <div>
              변경 후
              <b>
                {short(day)} · {start}
              </b>
            </div>
          </div>
        )}
        {visit.activeChange?.proposed?.address && (
          <label>
            <input
              type="checkbox"
              name="acceptAddress"
              defaultChecked={visit.activeChange.status === "PROPOSED"}
            />{" "}
            고객 요청 주소 반영: {visit.activeChange.proposed.address}
          </label>
        )}
        <details>
          <summary>변경 사유 (선택)</summary>
          <input aria-label="변경 사유" name="reason" maxLength={255} />
        </details>
        <p>고객이 수락하면 방문 시간이 바뀌어요.</p>
        {children}
      </div>
      <div className={styles.dock}>
        <button type="button" onClick={onCancel}>
          취소
        </button>
        <button type="submit" disabled={!selected || disabled}>
          변경 시간 제안
        </button>
      </div>
    </>
  );
}
