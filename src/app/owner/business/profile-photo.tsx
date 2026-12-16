import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { ApiError, requestApi } from "@/lib/api";
import { ownerHeaders } from "@/lib/owner-settings-api";
import { currentSessionMatches } from "../settings/owner-settings";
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
}: {
  token: string | null;
  expire: () => void;
}) {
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
        if (error instanceof ApiError && error.status === 401) expire();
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

  async function upload(file: File) {
    if (!token || loading || saving) return;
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
      if (!currentSessionMatches(token)) return;
      const value = await photoRequest(token, blob);
      setPhoto(value);
      setNotice("업체 사진을 변경했어요.");
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) expire();
      else setNotice("사진을 저장하지 못했어요. 다시 시도해 주세요.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button
        className={s.photo}
        type="button"
        aria-label="업체 사진 변경"
        disabled={!token || loading || saving}
        onClick={() => picker.current?.click()}
      >
        {photo ? (
          <Image
            alt="업체 프로필"
            src={photo}
            width={116}
            height={116}
            unoptimized
          />
        ) : (
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <path d="M4 11v10h16V11M2 9l2-6h16l2 6c0 3-4 4-5 1.2-1 2.6-4 2.6-5 0-1 2.6-4 2.6-5 0C6 13 2 12 2 9ZM9 21v-6h5v6" />
          </svg>
        )}
        <span>
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <path d="M3 8a2 2 0 0 1 2-2h3l1.4-2h5.2L16 6h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
            <circle cx="12" cy="13" r="3.9" />
          </svg>
        </span>
      </button>
      <input
        type="file"
        ref={picker}
        hidden
        accept="image/jpeg,image/png,image/webp,image/avif"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (file) void upload(file);
        }}
      />
      <output className={s.notice} role="status">
        {saving ? "사진 저장 중…" : notice}
      </output>
    </>
  );
}
