"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Icon, Row, DetailHeader } from "../business/controls";
import ProfilePhoto from "../business/profile-photo";
import s from "../business/business.module.css";
import { Hours } from "./hours";
import type { InputHTMLAttributes, ReactNode } from "react";
import type { searchOwnerLocation } from "@/lib/owner-settings-api";
import {
  type SettingsData,
  type SettingsSection,
  type SettingErrors,
  workCategories,
  validateBusiness,
  validateBooking,
  validateWorkTypes,
  validateServiceAreas,
  nullableText,
  missingAutoBookingSetup,
  isSettingsSectionDirty,
  refreshSettingsDraft,
  setWorkTypeActive,
} from "@/lib/owner-settings";
import common from "../_components/owner-auth.module.css";
import styles from "./settings.module.css";

const sections: Record<SettingsSection, string> = {
  business: "업체정보",
  regions: "방문지역",
  hours: "영업시간",
  work: "작업시간",
  intake: "접수·예약",
};
const sectionKeys = Object.keys(sections) as SettingsSection[];
const titles = {
  business: "업체 정보",
  regions: "출장 지역",
  work: "작업별 소요시간",
  intake: "접수·예약 설정",
  hours: "영업시간",
};
const subscribe = () => () => {};

function Field({
  label,
  error,
  children,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  error?: string;
  children?: ReactNode;
}) {
  return (
    <div className={common.field}>
      <label className={common.label} htmlFor={props.id}>
        {label}
      </label>
      <input
        {...props}
        className={common.input}
        aria-invalid={!!error}
        aria-describedby={error ? `${props.id}-error` : undefined}
      />
      {error && (
        <p id={`${props.id}-error`} className={common.error}>
          {error}
        </p>
      )}
      {children}
    </div>
  );
}

type Search = (
  kind: "addresses" | "regions",
  input: string,
  signal: AbortSignal,
) => ReturnType<typeof searchOwnerLocation>;

function LocationSearch({
  kind,
  search,
  selected,
  onSelect,
}: {
  kind: "addresses" | "regions";
  search: Search;
  selected?: SettingsData["serviceAreas"];
  onSelect: (item: Awaited<ReturnType<Search>>[number]) => void;
}) {
  const [input, setInput] = useState("");
  const [results, setResults] = useState<Awaited<ReturnType<Search>> | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function find() {
    if (pending.current || !input.trim()) return;
    const controller = new AbortController();
    pending.current = controller;
    setResults(null);
    setError(false);
    setBusy(true);
    try {
      const items = await search(
        kind,
        input,
        AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
      );
      if (!controller.signal.aborted) setResults(items);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  const address = kind === "addresses";
  return (
    <div className={styles.searchBox} aria-busy={busy}>
      <div className={styles.search}>
        <button
          type="button"
          aria-label={address ? "출발지 검색" : "방문지역 검색"}
          disabled={busy || !input.trim()}
          onClick={() => void find()}
        >
          <Icon name="search" />
        </button>
        <input
          type="search"
          aria-label={address ? "새 출발지 검색어" : "방문지역 검색어"}
          placeholder={address ? "도로명 또는 건물명 검색" : "시·군·구 검색"}
          enterKeyHint="search"
          maxLength={100}
          disabled={busy}
          value={input}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (!e.nativeEvent.isComposing) void find();
            }
          }}
          onChange={(e) => {
            setInput(e.target.value);
            setResults(null);
            setError(false);
          }}
        />
      </div>
      {busy && <p role="status">검색 중…</p>}
      {error && (
        <p role="alert" className={common.error}>
          검색하지 못했어요. 다시 시도해 주세요.
        </p>
      )}
      {results?.length === 0 && (
        <p role="status" className={common.hint}>
          검색 결과가 없어요.
        </p>
      )}
      {results?.map((item, index) => {
        const added = selected?.some((a) => a.regionCode === item.regionCode);
        const label = "address" in item ? item.address : item.regionName;
        return (
          <button
            className={styles.result}
            disabled={added}
            aria-label={label + (added ? " 추가됨" : " 선택")}
            type="button"
            key={`${label}-${index}`}
            onClick={() => {
              onSelect(item);
              setInput("");
              setResults(null);
            }}
          >
            {label}
            {added ? "추가됨" : <Icon name="plus" />}
          </button>
        );
      })}
    </div>
  );
}

function Stepper({
  id,
  label,
  name,
  value,
  error,
  onChange,
  max = 1440,
  min = 1,
  step = 15,
}: {
  id: string;
  label: string;
  name: string;
  value: number | null;
  error?: string;
  onChange: (value: string) => void;
  max?: number;
  min?: number;
  step?: number;
}) {
  const valid = value !== null && Number.isFinite(value);
  return (
    <div>
      <div className={styles.line}>
        <label htmlFor={id}>{label}</label>
        <div className={styles.stepper}>
          <button
            type="button"
            aria-label={label + " 줄이기"}
            disabled={value === null || (valid && value <= min && step !== 1)}
            onClick={() =>
              onChange(
                step === 1 && value === 1
                  ? ""
                  : String(valid ? Math.max(min, value - step) : min),
              )
            }
          >
            <Icon name="minus" />
          </button>
          <input
            id={id}
            aria-label={name}
            type="number"
            inputMode="numeric"
            value={valid ? value : ""}
            placeholder={step === 1 ? "제한 없음" : ""}
            min={min}
            max={max}
            aria-invalid={!!error}
            onChange={(e) => onChange(e.target.value)}
          />
          {valid && <span>{step === 1 ? "건" : "분"}</span>}
          <button
            type="button"
            aria-label={label + " 늘리기"}
            disabled={valid && value >= max}
            onClick={() =>
              onChange(
                String(
                  valid ? Math.min(max, value + step) : Math.max(min, step),
                ),
              )
            }
          >
            <Icon name="plus" />
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className={common.error}>
          {error}
        </p>
      )}
    </div>
  );
}
export default function SettingsForm({
  initialSection = null,
  token,
  expire,
  onBack,
  initialData,
  onSave,
  onReload,
  onSearchLocation,
  preview = false,
}: {
  initialData: SettingsData;
  token?: string;
  expire?: () => void;
  initialSection?: SettingsSection | null;
  onBack?: () => void;
  onSave: (
    section: SettingsSection,
    data: SettingsData,
    saved: SettingsData,
  ) => Promise<SettingsData>;
  onReload?: () => Promise<SettingsData>;
  onSearchLocation?: Search;
  preview?: boolean;
}) {
  const [saved, setSaved] = useState(initialData);
  const ready = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const [draft, setDraft] = useState(initialData);
  const [section, setSection] = useState<SettingsSection | null>(
    initialSection,
  );
  const [errors, setErrors] = useState<SettingErrors>({});
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [needsReload, setNeedsReload] = useState(false);
  const [addressTab, setAddressTab] = useState(false);
  const heading = useRef<HTMLElement>(null);
  const lock = useRef(false);
  const mounted = useRef(true);
  const dirty = sectionKeys.some((key) =>
    isSettingsSectionDirty(key, draft, saved),
  );
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const router = useRouter();
  function related(next: SettingsSection) {
    if (!onBack) return open(next);
    if (
      !dirty ||
      window.confirm("저장하지 않은 변경 사항을 버리고 이동할까요?")
    )
      router.push("/owner/settings?from=business&section=" + next);
  }
  function open(next: SettingsSection | null) {
    setSection(next);
    setAddressTab(false);
    window.scrollTo(0, 0);
    setErrors({});
    setNotice("");

    requestAnimationFrame(() => heading.current?.focus());
  }
  function cancel() {
    if (!section) return;
    setDraft((d) => refreshSettingsDraft(section, d, saved, saved));
    setErrors({});
    setNotice("이 항목의 변경을 취소했어요.");
  }
  async function reconcile() {
    setNeedsReload(true);
    try {
      const current = await onReload!();
      if (!mounted.current) return;
      setDraft((values) => refreshSettingsDraft(null, values, saved, current));
      setSaved(current);
      setNeedsReload(false);
      setNotice("서버의 현재 상태를 확인했어요. 작성하던 내용은 유지했어요.");
    } catch {
      if (mounted.current)
        setNotice(
          "서버 상태를 아직 확인하지 못했어요. 다시 확인한 뒤 저장해 주세요.",
        );
    }
  }
  async function save(form: HTMLFormElement) {
    if (!section || lock.current) return;
    if (needsReload) {
      lock.current = true;
      setBusy(true);
      try {
        await reconcile();
      } finally {
        lock.current = false;
        if (mounted.current) setBusy(false);
      }
      return;
    }
    const candidate =
      section === "business"
        ? {
            ...draft,
            business: {
              ...draft.business,
              businessName: draft.business.businessName.trim(),
              contactPhone: nullableText(draft.business.contactPhone ?? ""),
              serviceDescription: nullableText(
                draft.business.serviceDescription ?? "",
              ),
              customerNotice: nullableText(draft.business.customerNotice ?? ""),
            },
          }
        : draft;
    const found =
      section === "business"
        ? validateBusiness(candidate.business)
        : section === "regions"
          ? validateServiceAreas(draft.serviceAreas)
          : section === "hours"
            ? validateBooking(draft.booking)
            : section === "work"
              ? validateWorkTypes(draft.workTypes)
              : candidate.booking.autoBookingEnabled &&
                  !saved.booking.autoBookingEnabled &&
                  autoBookingError
                ? { auto: autoBookingError }
                : {};
    if (section === "business" && Object.keys(found).length)
      setAddressTab(!!found.address);
    setErrors(found);
    setNotice("");
    if (Object.keys(found).length) {
      requestAnimationFrame(() =>
        form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      );
      return;
    }
    lock.current = true;
    setBusy(true);
    try {
      const result = await onSave(section, candidate, saved);
      if (!mounted.current) return;
      setSaved(result);
      setDraft((d) => refreshSettingsDraft(section, d, saved, result));
      setNotice(
        preview ? "이 항목을 미리보기에 저장했어요." : "이 항목을 저장했어요.",
      );
    } catch (e) {
      if (section === "intake" && onReload) await reconcile();
      if (mounted.current)
        setErrors({
          save:
            e instanceof Error
              ? e.message
              : "저장하지 못했어요. 입력한 내용을 유지했으니 다시 시도해 주세요.",
        });
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function updateBooking(
    key: "maxDailyVisits" | "bufferMinutes",
    value: string,
  ) {
    setNotice("");
    setErrors({});
    setDraft((d) => ({
      ...d,
      booking: {
        ...d.booking,
        [key]:
          value === ""
            ? key === "maxDailyVisits"
              ? null
              : NaN
            : Number(value),
      },
    }));
  }
  const missing = missingAutoBookingSetup(saved);
  const autoBookingError = missing.length
    ? `먼저 ${missing.join(" · ")}을 저장해 주세요.`
    : "";
  const selectedDirty =
    section !== null && isSettingsSectionDirty(section, draft, saved);

  return (
    <main
      tabIndex={-1}
      ref={heading}
      className={`${common.page} ${s.page} ${styles.page}`}
    >
      {preview && (
        <p className={styles.preview}>
          화면 검증용 · 예시 정보 · 새로고침하면 초기화돼요
        </p>
      )}
      {section ? (
        <DetailHeader
          title={titles[section]}
          disabled={busy}
          backLabel={onBack ? "업체 운영으로" : "설정 목록으로"}
          onBack={() => {
            if (!onBack) return open(null);
            if (
              !dirty ||
              window.confirm("저장하지 않은 변경 사항을 버리고 나갈까요?")
            )
              onBack();
          }}
        />
      ) : preview ? (
        <h1>업체 설정</h1>
      ) : (
        <DetailHeader
          title="업체 설정"
          href="/owner/account"
          backLabel="내 계정으로"
        />
      )}
      {!section ? (
        <>
          <div>
            <h2 className={styles.businessName}>
              {saved.business.businessName}
            </h2>
            <p className={common.description}>
              우리 업체의 접수와 방문 기준을 설정해요.
            </p>
          </div>
          <nav aria-label="업체 설정 항목" className={styles.menu}>
            {sectionKeys.map((key) => (
              <button
                key={key}
                type="button"
                disabled={!ready}
                onClick={() => open(key)}
                className={styles.menuRow}
              >
                <span>
                  {sections[key]}
                  <small>
                    {key === "business"
                      ? "업체명 · 연락처 · 고객 안내"
                      : key === "regions"
                        ? `${saved.serviceAreas.length}개 지역`
                        : key === "hours"
                          ? "요일별 시간 · 휴무 · 예약 기준"
                          : key === "work"
                            ? "제공 작업 · 자동 예약 허용 · 소요시간"
                            : `신규 접수 ${saved.intakePaused ? "중지" : "받는 중"} · 자동 예약 ${saved.booking.autoBookingEnabled ? "켜짐" : "꺼짐"}`}
                  </small>
                </span>
                <Image
                  className={styles.forward}
                  src="/owner/settings-back.svg"
                  alt=""
                  width={20}
                  height={20}
                />
              </button>
            ))}
          </nav>
          {dirty && (
            <p className={common.notice}>
              저장하지 않은 변경사항이 있어요. 각 항목에서 저장하거나 취소해
              주세요.
            </p>
          )}
        </>
      ) : (
        <form
          className={styles.form}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!e.currentTarget.querySelector("dialog[open]"))
              void save(e.currentTarget);
          }}
        >
          <fieldset
            disabled={busy || needsReload}
            className={styles.fields}
            onChangeCapture={() => {
              setNotice("");
              setErrors({});
            }}
          >
            {section === "business" && (
              <>
                <div className={styles.tabs}>
                  <button
                    type="button"
                    aria-pressed={!addressTab}
                    onClick={() => setAddressTab(false)}
                  >
                    고객에게 보이는 정보
                  </button>
                  <button
                    type="button"
                    aria-pressed={addressTab}
                    onClick={() => setAddressTab(true)}
                  >
                    출장 출발지
                  </button>
                </div>
                {addressTab ? (
                  <>
                    <div className={styles.summary}>
                      <Icon name="region" />
                      <div>
                        <h2>출장 출발지</h2>
                        <p>첫 방문지까지의 이동시간을 계산할 때 써요.</p>
                      </div>
                    </div>
                    <Field
                      id="address"
                      label="출발지 주소"
                      value={draft.business.address ?? "미설정"}
                      readOnly
                      error={errors.address}
                    >
                      <p className={common.hint}>
                        새 출발지는 검색 결과에서 선택한 뒤 저장해 주세요.
                      </p>
                    </Field>
                    {onSearchLocation && (
                      <LocationSearch
                        kind="addresses"
                        search={onSearchLocation}
                        onSelect={(item) => {
                          if (!("address" in item)) return;
                          setNotice("");
                          setDraft((value) => ({
                            ...value,
                            business: { ...value.business, ...item },
                          }));
                          setErrors((value) => {
                            const next = { ...value };
                            delete next.address;
                            return next;
                          });
                        }}
                      />
                    )}
                  </>
                ) : (
                  <>
                    {token && (
                      <ProfilePhoto
                        token={token}
                        expire={expire}
                        mode="edit"
                        businessName={saved.business.businessName}
                      />
                    )}
                    <Field
                      id="businessName"
                      label="업체 이름"
                      value={draft.business.businessName}
                      maxLength={100}
                      autoComplete="organization"
                      error={errors.businessName}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          business: {
                            ...draft.business,
                            businessName: e.target.value,
                          },
                        })
                      }
                    />
                    <Field
                      id="contactPhone"
                      label="대표 연락처 (선택)"
                      placeholder="로그인 번호와 같으면 비워 주세요"
                      type="tel"
                      value={draft.business.contactPhone ?? ""}
                      error={errors.contactPhone}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          business: {
                            ...draft.business,
                            contactPhone: e.target.value || null,
                          },
                        })
                      }
                    ></Field>
                    <Field
                      id="serviceDescription"
                      label="제공 서비스 안내 (선택)"
                      value={draft.business.serviceDescription ?? ""}
                      maxLength={255}
                      error={errors.serviceDescription}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          business: {
                            ...draft.business,
                            serviceDescription: e.target.value || null,
                          },
                        })
                      }
                    />
                    <div className={common.field}>
                      <label htmlFor="customerNotice" className={common.label}>
                        고객 안내 문구 (선택)
                      </label>
                      <textarea
                        id="customerNotice"
                        className={styles.textarea}
                        value={draft.business.customerNotice ?? ""}
                        maxLength={500}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            business: {
                              ...draft.business,
                              customerNotice: e.target.value || null,
                            },
                          })
                        }
                      />
                    </div>
                  </>
                )}
              </>
            )}
            {section === "regions" && (
              <>
                {onSearchLocation && (
                  <LocationSearch
                    kind="regions"
                    selected={draft.serviceAreas}
                    search={onSearchLocation}
                    onSelect={(item) => {
                      if (!item.regionCode || !item.regionName) return;
                      const { regionCode, regionName } = item;
                      setDraft((value) =>
                        value.serviceAreas.some(
                          (area) => area.regionCode === regionCode,
                        )
                          ? value
                          : {
                              ...value,
                              serviceAreas: [
                                ...value.serviceAreas,
                                { regionCode, regionName },
                              ],
                            },
                      );
                      setNotice("");
                      setErrors({});
                    }}
                  />
                )}
                <h2>
                  출장 지역{" "}
                  <strong className={styles.count}>
                    {draft.serviceAreas.length}곳
                  </strong>
                </h2>
                {!draft.serviceAreas.length && (
                  <p className={styles.hint}>
                    출장 가능한 시·군·구를 검색해 추가해 주세요.
                  </p>
                )}
                {Object.entries(
                  Object.groupBy(
                    draft.serviceAreas,
                    (a) => a.regionName.trim().split(/\s+/)[0],
                  ),
                ).map(([area, items]) => (
                  <div key={area}>
                    <p className={styles.hint}>{area}</p>
                    <div className={styles.chips}>
                      {items?.map((a) => (
                        <button
                          type="button"
                          key={a.regionCode}
                          disabled={!preview && !onSearchLocation}
                          aria-label={a.regionName + " 삭제"}
                          onClick={() => {
                            setDraft({
                              ...draft,
                              serviceAreas: draft.serviceAreas.filter(
                                (v) => v.regionCode !== a.regionCode,
                              ),
                            });
                            setNotice("");
                            setErrors({});
                          }}
                        >
                          <span>
                            {a.regionName.trim().slice(area.length).trim() ||
                              area}
                          </span>
                          <Icon name="close" />
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                {preview && (
                  <>
                    <p className={common.hint}>검증용 예시 지역 선택</p>
                    {[
                      { regionCode: "41281", regionName: "경기 고양시 덕양구" },
                      {
                        regionCode: "41285",
                        regionName: "경기 고양시 일산동구",
                      },
                      { regionCode: "11500", regionName: "서울 강서구" },
                    ].map((a) => (
                      <button
                        className={`${common.button} ${common.secondary}`}
                        key={a.regionCode}
                        type="button"
                        disabled={draft.serviceAreas.some(
                          (v) => v.regionCode === a.regionCode,
                        )}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            serviceAreas: [...draft.serviceAreas, a],
                          })
                        }
                      >
                        {a.regionName} 추가
                      </button>
                    ))}
                  </>
                )}
                <p className={styles.hint}>
                  <Icon name="info" />
                  지역을 구분하기 어려운 주소는 사장님께 확인을 요청해요.
                </p>
                {errors.serviceAreas && (
                  <p role="alert" className={common.error}>
                    {errors.serviceAreas}
                  </p>
                )}
              </>
            )}
            {section === "hours" && (
              <>
                <Hours
                  hours={draft.booking.businessHours}
                  onChange={(businessHours) => {
                    setErrors({});
                    setNotice("");
                    setDraft({
                      ...draft,
                      booking: { ...draft.booking, businessHours },
                    });
                  }}
                />
                <div className={styles.divider}>
                  <h2>예약 기준</h2>
                  <label className={styles.line}>
                    점심시간
                    <input
                      type="checkbox"
                      className={styles.toggle}
                      aria-label="점심시간 설정"
                      checked={draft.booking.lunchStart !== null}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          booking: {
                            ...draft.booking,
                            lunchStart: e.target.checked ? "12:00" : null,
                            lunchEnd: e.target.checked ? "13:00" : null,
                          },
                        })
                      }
                    />
                  </label>
                  {draft.booking.lunchStart !== null && (
                    <div className={styles.pair}>
                      {(["lunchStart", "lunchEnd"] as const).map((key) => (
                        <Field
                          key={key}
                          id={key}
                          label={
                            key === "lunchStart" ? "점심 시작" : "점심 종료"
                          }
                          type="time"
                          value={draft.booking[key] ?? ""}
                          error={errors[key]}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              booking: {
                                ...draft.booking,
                                [key]: e.target.value,
                              },
                            })
                          }
                        />
                      ))}
                    </div>
                  )}

                  <Stepper
                    id="maxDailyVisits"
                    label="하루 방문 한도"
                    name="하루 최대 방문 건수 (선택)"
                    value={draft.booking.maxDailyVisits}
                    step={1}
                    max={Number.MAX_SAFE_INTEGER}
                    error={errors.maxDailyVisits}
                    onChange={(v) => updateBooking("maxDailyVisits", v)}
                  />
                  <Stepper
                    id="bufferMinutes"
                    label="이동 여유시간"
                    name="일정 사이 여유시간 (분)"
                    min={0}
                    value={draft.booking.bufferMinutes}
                    error={errors.bufferMinutes}
                    onChange={(v) => updateBooking("bufferMinutes", v)}
                  />
                  <p className={styles.hint}>
                    <Icon name="info" />
                    변경된 시간은 새 예약부터 적용돼요.
                  </p>
                </div>
              </>
            )}
            {section === "work" && (
              <>
                <div className={styles.summary}>
                  <Icon name="work" />
                  <div>
                    <h2>
                      제공하는 작업{" "}
                      {draft.workTypes.filter((w) => w.isActive).length}개
                    </h2>
                    <p>현장에서 걸리는 시간만 설정해 주세요.</p>
                  </div>
                </div>
                <div>
                  {draft.workTypes.map((w, i) => (
                    <section key={w.workCategory} className={styles.work}>
                      <label className={styles.line}>
                        <strong>{workCategories[w.workCategory]}</strong>
                        <input
                          type="checkbox"
                          className={styles.toggle}
                          checked={w.isActive}
                          onChange={(e) => {
                            const isActive = e.target.checked;
                            setDraft((current) => ({
                              ...current,
                              workTypes: current.workTypes.map((v) =>
                                v.workCategory === w.workCategory
                                  ? setWorkTypeActive(
                                      v,
                                      isActive,
                                      saved.workTypes,
                                    )
                                  : v,
                              ),
                            }));
                          }}
                        />
                      </label>
                      {w.isActive && (
                        <>
                          <div className={styles.workDetails}>
                            <Stepper
                              id={`duration-${i}`}
                              label="소요시간"
                              name="작업시간 (분)"
                              value={w.durationMinutes}
                              error={errors[`workTypes[${i}].durationMinutes`]}
                              onChange={(v) => {
                                setNotice("");
                                setErrors({});
                                setDraft({
                                  ...draft,
                                  workTypes: draft.workTypes.map((item, n) =>
                                    n === i
                                      ? {
                                          ...item,
                                          durationMinutes:
                                            v === "" ? NaN : Number(v),
                                        }
                                      : item,
                                  ),
                                });
                              }}
                            />
                            <label className={styles.line}>
                              자동 예약 허용
                              <input
                                type="checkbox"
                                className={styles.toggle}
                                checked={w.autoBookingAllowed}
                                onChange={(e) =>
                                  setDraft({
                                    ...draft,
                                    workTypes: draft.workTypes.map((v, n) =>
                                      n === i
                                        ? {
                                            ...v,
                                            autoBookingAllowed:
                                              e.target.checked,
                                          }
                                        : v,
                                    ),
                                  })
                                }
                              />
                            </label>
                          </div>
                        </>
                      )}
                    </section>
                  ))}
                </div>
                <p className={styles.hint}>
                  <Icon name="info" />
                  이동시간과 여유시간은 별도로 더해요.
                </p>
                <Row
                  name="영업시간"
                  icon="hours"
                  value={`여유시간 ${saved.booking.bufferMinutes}분`}
                  onClick={() => related("hours")}
                />
              </>
            )}
            {section === "intake" && (
              <>
                <div className={styles.summary}>
                  <Icon name="intake" />
                  <div>
                    <h2>
                      {draft.intakePaused
                        ? "새 문의 접수 중지"
                        : "새 문의 받는 중"}
                    </h2>
                    <p>
                      {draft.intakePaused
                        ? "기존 상담과 확정된 예약은 유지돼요."
                        : draft.booking.autoBookingEnabled
                          ? "조건에 맞는 작업은 고객이 시간을 선택해요."
                          : "방문시간은 사장님이 직접 정해요."}
                    </p>
                  </div>
                </div>
                <div>
                  <label className={styles.line}>
                    <span>
                      새 문의 받기
                      <small>
                        영업시간이 끝나도 고객이 문의를 남길 수 있어요.
                      </small>
                    </span>
                    <input
                      type="checkbox"
                      className={styles.toggle}
                      aria-label="새 문의 받기"
                      checked={!draft.intakePaused}
                      disabled={
                        !preview &&
                        draft.booking.autoBookingEnabled !==
                          saved.booking.autoBookingEnabled
                      }
                      onChange={(e) =>
                        setDraft({ ...draft, intakePaused: !e.target.checked })
                      }
                    />
                  </label>
                  <label className={styles.line}>
                    <span>
                      자동 예약
                      <small>출장 지역과 영업시간, 이동시간을 반영해요.</small>
                    </span>
                    <input
                      type="checkbox"
                      className={styles.toggle}
                      aria-label="자동 예약 켜기"
                      checked={draft.booking.autoBookingEnabled}
                      disabled={
                        !preview && draft.intakePaused !== saved.intakePaused
                      }
                      onChange={(e) => {
                        if (e.target.checked && autoBookingError) {
                          setErrors({ auto: autoBookingError });
                          return;
                        }
                        setDraft({
                          ...draft,
                          booking: {
                            ...draft.booking,
                            autoBookingEnabled: e.target.checked,
                          },
                        });
                      }}
                    />
                  </label>
                  {draft.intakePaused && !saved.intakePaused && (
                    <p className={common.notice}>
                      저장하면 새 고객의 접수를 받지 않아요. 기존 접수와 예약은
                      그대로예요.
                    </p>
                  )}
                  {draft.intakePaused && draft.booking.autoBookingEnabled && (
                    <p className={styles.hint}>
                      새 문의를 다시 받을 때까지 자동 예약도 쉬어요.
                    </p>
                  )}
                  {selectedDirty && !preview && (
                    <p className={styles.hint}>
                      다른 설정을 바꾸려면 먼저 이 변경을 저장해 주세요.
                    </p>
                  )}
                  {errors.auto ? (
                    <p role="alert" className={common.error}>
                      {errors.auto}
                    </p>
                  ) : (
                    missing.length > 0 && (
                      <p className={styles.hint}>
                        자동 예약에 필요한 설정: {missing.join(" · ")}
                      </p>
                    )
                  )}
                </div>
                <div className={styles.divider}>
                  <h2>자동 예약 조건</h2>
                  <Row
                    icon="work"
                    name="허용 작업"
                    value={
                      saved.workTypes.filter(
                        (w) => w.isActive && w.autoBookingAllowed,
                      ).length + "개"
                    }
                    onClick={() => related("work")}
                  />
                  <Row
                    icon="region"
                    name="출장 지역"
                    value={saved.serviceAreas.length + "곳"}
                    onClick={() => related("regions")}
                  />
                  <Row
                    icon="hours"
                    name="영업시간"
                    onClick={() => related("hours")}
                  />
                  {!saved.business.address && (
                    <Row
                      icon="business"
                      name="출장 출발지"
                      value="미설정"
                      onClick={() => related("business")}
                    />
                  )}
                </div>
              </>
            )}
          </fieldset>
          <footer className={styles.footer}>
            {errors.save && (
              <p role="alert" className={common.error}>
                {errors.save}
              </p>
            )}
            <p role="status" className={styles.status}>
              {notice}
            </p>
            <button
              type="button"
              disabled={busy || needsReload || (!selectedDirty && !onBack)}
              onClick={selectedDirty ? cancel : onBack}
            >
              취소
            </button>
            <button
              aria-label={
                busy
                  ? "처리 중…"
                  : needsReload
                    ? "서버 상태 다시 확인"
                    : "변경사항 저장"
              }
              type="submit"
              disabled={busy || (!selectedDirty && !needsReload)}
            >
              {busy ? "처리 중…" : needsReload ? "서버 상태 다시 확인" : "저장"}
            </button>
          </footer>
        </form>
      )}
    </main>
  );
}
