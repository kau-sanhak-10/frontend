import { useCallback, useEffect } from "react";
import { useLoad } from "./use-load";
import type { InquirySource } from "@/lib/owner-inquiries/source";
import { loadNotifications } from "@/lib/owner-work/source";

const REFRESH_MS = 30_000;

export function useNotifications(source: InquirySource) {
  const fetcher = useCallback(() => loadNotifications(source), [source]);
  const state = useLoad(fetcher);
  const { refresh } = state;
  // 화면이 보일 때만 30초마다 새로 불러오고, 다른 탭·앱에서 돌아오면 바로 불러옵니다.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(tick, REFRESH_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);

  return state;
}
