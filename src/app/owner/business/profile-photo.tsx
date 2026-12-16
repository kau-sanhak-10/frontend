import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { ApiError, requestApi } from "@/lib/api";
import { ownerHeaders } from "@/lib/owner-settings-api";
import { getSessionSnapshot, snapshotToState } from "@/lib/owner-auth/session";
import { DetailHeader } from "./controls";
import ui from "../settings/settings.module.css";
import s from "./business.module.css";

async function thumbnail(file: File) {
  const image = await createImageBitmap(file);
  try {
    const side = Math.min(image.width, image.height);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 384;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error();
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 384, 384);
    ctx.drawImage(
      image,
      (image.width - side) / 2,
      (image.height - side) / 2,
      side,
      side,
      0,
      0,
      384,
      384,
    );
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error())),
        "image/jpeg",
        0.88,
      ),
    );
  } finally {
    image.close();
  }
}

async function photoRequest(token: string, body?: Blob) {
  const headers = new Headers(ownerHeaders(token));
  if (body) headers.set("Content-Type", "image/jpeg");
  const jpeg = await requestApi<unknown>("/api/v1/owner/business/photo", {
    method: body ? "PUT" : "GET",
    headers,
    body,
    signal: AbortSignal.timeout(12000),
  });
  if (!body && jpeg === null) return null;
  if (
    typeof jpeg !== "string" ||
    jpeg.length > 349528 ||
    !jpeg.startsWith("/9j/")
  )
    throw new Error();
  return "data:image/jpeg;base64," + jpeg;
}

export default function ProfilePhoto({
  token,
  expire,
  mode = "dashboard",
  businessName,
}: {
  token: string | null;
  expire?: () => void;
  mode?: "dashboard" | "edit" | "view";
  businessName?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [candidate, setCandidate] = useState<Blob | null>(null);
  const [preview, setPreview] = useState("");
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  const picker = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!token);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!token) return;
    let active = true;
    photoRequest(token)
      .then((value) => {
        if (active) setPhoto(value);
      })
      .catch((error) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) expire?.();
        else setNotice("업체 사진을 불러오지 못했어요. 다시 열어 주세요.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, expire]);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(""), 4500);
    return () => clearTimeout(timeout);
  }, [notice]);

  async function selectPhoto(file: File) {
    if (!token || loading || saving) return;
    setCandidate(null);
    setPreview("");
    if (
      !["image/jpeg", "image/png", "image/webp", "image/avif"].includes(
        file.type,
      ) ||
      file.size > 15 * 1024 * 1024
    ) {
      setNotice("15MB 이하의 JPG, PNG, WebP, AVIF 사진을 골라 주세요.");
      return;
    }
    setSaving(true);
    setNotice("");
    try {
      const blob = await thumbnail(file);
      setCandidate(blob);
      setPreview(URL.createObjectURL(blob));
    } catch {
      setNotice("사진을 읽지 못했어요. 다른 사진을 골라 주세요.");
    } finally {
      setSaving(false);
    }
  }

  async function apply() {
    if (!token || saving || !candidate) return;
    const state = snapshotToState(getSessionSnapshot());
    if (state.status !== "active" || state.session.accessToken !== token) {
      setNotice("로그인 상태가 바뀌었어요. 다시 로그인해 주세요.");
      return;
    }
    setSaving(true);
    setNotice("");
    try {
      const next = await photoRequest(token, candidate);
      setPhoto(next);
      dialog.current?.close();
      setNotice("업체 사진을 변경했어요.");
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) expire?.();
      else setNotice("사진을 저장하지 못했어요. 다시 시도해 주세요.");
    } finally {
      setSaving(false);
    }
  }
  const avatar = (src: string | null) =>
    src ? (
      <Image alt="업체 프로필" src={src} width={384} height={384} unoptimized />
    ) : (
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="M4 11v10h16V11M2 9l2-6h16l2 6c0 3-4 4-5 1.2-1 2.6-4 2.6-5 0-1 2.6-4 2.6-5 0C6 13 2 12 2 9ZM9 21v-6h5v6" />
      </svg>
    );
  if (mode === "view") return <div className={s.avatar}>{avatar(photo)}</div>;
  return (
    <>
      <button
        className={mode === "edit" ? ui.identity : s.photo}
        type="button"
        aria-label="업체 사진 변경"
        disabled={!token || loading || saving}
        onClick={() => {
          setNotice("");
          dialog.current?.showModal();
        }}
      >
        {mode === "edit" ? (
          <>
            <span className={s.avatar}>{avatar(photo)}</span>
            <span>
              <strong>{businessName}</strong>업체 사진 변경
            </span>
          </>
        ) : (
          avatar(photo)
        )}
        {mode === "dashboard" && (
          <span>
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M3 8a2 2 0 0 1 2-2h3l1.4-2h5.2L16 6h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
              <circle cx="12" cy="13" r="3.9" />
            </svg>
          </span>
        )}
      </button>
      <dialog
        className={s.photoEditor}
        ref={dialog}
        aria-label="업체 사진"
        onCancel={(e) => {
          if (saving) e.preventDefault();
          else setNotice("");
        }}
        onClose={() => {
          setCandidate(null);
          setPreview("");
        }}
      >
        <DetailHeader
          title="업체 사진"
          backLabel="사진 편집 닫기"
          disabled={saving}
          onBack={() => {
            setNotice("");
            dialog.current?.close();
          }}
        />
        <div className={s.largeAvatar}>{avatar(preview || photo)}</div>
        <button
          type="button"
          className={ui.secondary}
          disabled={saving}
          onClick={() => picker.current?.click()}
        >
          사진 선택
        </button>
        <p className={ui.hint}>
          사진 가운데가 원형으로 보여요. 사진은 다른 업체 정보와 별도로
          저장돼요.
        </p>
        <input
          type="file"
          ref={picker}
          hidden
          accept="image/jpeg,image/png,image/webp,image/avif"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (file) void selectPhoto(file);
          }}
        />

        <p role="status">{notice}</p>
        <footer className={ui.footer}>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              setNotice("");
              dialog.current?.close();
            }}
          >
            취소
          </button>
          <button
            type="button"
            disabled={!candidate || !preview || saving}
            onClick={() => void apply()}
          >
            {saving ? "처리 중…" : "사진 적용"}
          </button>
        </footer>
      </dialog>
      <output className={s.notice} role="status">
        {notice}
      </output>
    </>
  );
}
