import { useRef, useState } from "react";
import { type BusinessHour } from "@/lib/owner-settings";
import { Icon } from "../business/controls";
import s from "../business/business.module.css";
import ui from "./settings.module.css";
import common from "../_components/owner-auth.module.css";

const weekdays = ["월", "화", "수", "목", "금", "토", "일"];
export function Hours({
  hours,
  onChange,
}: {
  hours: BusinessHour[];
  onChange: (next: BusinessHour[]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [days, setDays] = useState<number[]>([]);
  const [multi, setMulti] = useState(false);
  const [closed, setClosed] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  function edit(day?: BusinessHour) {
    setDays(day ? [day.dayOfWeek] : [1, 2, 3, 4, 5]);
    setMulti(!day);
    const sample = day ?? hours.find((h) => !h.isClosed);
    setStart(sample?.openTime ?? "09:00");
    setEnd(sample?.closeTime ?? "18:00");
    setClosed(day?.isClosed ?? false);
    dialog.current?.showModal();
  }
  function update(
    selected: number[],
    off: boolean,
    open: string,
    close: string,
  ) {
    onChange(
      hours.map((h) =>
        selected.includes(h.dayOfWeek)
          ? {
              ...h,
              isClosed: off,
              openTime: off ? null : open,
              closeTime: off ? null : close,
            }
          : h,
      ),
    );
  }
  const invalid = !closed && (!start || !end || end <= start);
  const label =
    multi || !days.length ? "여러 요일" : weekdays[days[0] - 1] + "요일";
  return (
    <div>
      <div className={ui.heading}>
        <h2>요일별 영업시간</h2>
        <button type="button" onClick={() => edit()}>
          여러 요일 편집
        </button>
      </div>
      {hours.map((h) => {
        const day = weekdays[h.dayOfWeek - 1] + "요일";
        return (
          <div className={ui.line} key={day}>
            <span>{day}</span>
            <button
              type="button"
              className={ui.time}
              onClick={() => edit(h)}
              aria-label={
                day +
                " 시간 편집 " +
                (h.isClosed ? "휴무" : h.openTime + "–" + h.closeTime)
              }
            >
              {h.isClosed ? (
                "휴무"
              ) : (
                <>
                  {h.openTime} – {h.closeTime}
                  <Icon name="down" />
                </>
              )}
            </button>
            <label className={ui.switchTarget}>
              <input
                className={ui.toggle}
                type="checkbox"
                aria-label={day + " 영업"}
                checked={!h.isClosed}
                onChange={(e) =>
                  update([h.dayOfWeek], !e.target.checked, "09:00", "18:00")
                }
              />
            </label>
          </div>
        );
      })}
      <dialog ref={dialog} className={s.sheet} aria-labelledby="hours-title">
        <div className={s.bar}>
          <h2 id="hours-title">{label} 편집</h2>
          <button
            type="button"
            className={s.close}
            aria-label="닫기"
            onClick={() => dialog.current?.close()}
          >
            <Icon name="close" />
          </button>
        </div>
        {multi && (
          <>
            <div className={ui.heading}>
              <strong>적용할 요일</strong>
              <button
                type="button"
                onClick={() => setDays(weekdays.map((_, i) => i + 1))}
              >
                매일
              </button>
            </div>
            <div className={ui.days}>
              {weekdays.map((d, i) => (
                <button
                  type="button"
                  key={d}
                  aria-pressed={days.includes(i + 1)}
                  onClick={() =>
                    setDays(
                      days.includes(i + 1)
                        ? days.filter((n) => n !== i + 1)
                        : [...days, i + 1],
                    )
                  }
                >
                  {d}
                </button>
              ))}
            </div>
          </>
        )}
        <label className={ui.line}>
          휴무
          <input
            type="checkbox"
            className={ui.toggle}
            checked={closed}
            onChange={(e) => setClosed(e.target.checked)}
          />
        </label>
        {!closed && (
          <div className={ui.pair}>
            <label>
              시작
              <input
                className={common.input}
                type="time"
                aria-label={label + " 시작"}
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
            </label>
            <label>
              종료
              <input
                className={common.input}
                type="time"
                aria-label={label + " 종료"}
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </label>
          </div>
        )}
        {invalid && (
          <p role="alert" className={common.error}>
            종료시간을 시작시간보다 늦게 설정해 주세요.
          </p>
        )}
        <div className={ui.actions}>
          <button type="button" onClick={() => dialog.current?.close()}>
            취소
          </button>
          <button
            type="button"
            disabled={!days.length || invalid}
            onClick={() => {
              update(days, closed, start, end);
              dialog.current?.close();
            }}
          >
            적용
          </button>
        </div>
      </dialog>
    </div>
  );
}
