// 사장님 업무 알림 서비스 워커 (FE-16 · B-26·B-27)
// 서버 푸시는 내용 없이 옵니다(BE-14). 그래서 고정 문구로 알림을 띄우고,
// 누르면 앱에서 알림 목록을 열 수 있게 안내합니다. 고객 정보는 넣지 않습니다.
const DEFAULT_TITLE = "일로 · 새 업무 알림";
const DEFAULT_BODY = "확인할 업무가 있어요. 눌러서 알림 목록을 열어 주세요.";
const TARGET_PATH = "/owner/notifications";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  // 나중에 서버가 제목·내용을 보내 주면 그걸 쓰고, 없으면 고정 문구를 씁니다.
  let data = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    data = {};
  }
  const title = typeof data.title === "string" ? data.title : DEFAULT_TITLE;
  const body = typeof data.body === "string" ? data.body : DEFAULT_BODY;
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: "ilro-owner-work",
      renotify: true,
      data: { path: TARGET_PATH },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(TARGET_PATH, self.location.origin).href;
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windows) => {
        const owners = windows.filter((client) => {
          const path = new URL(client.url).pathname;
          return path === "/owner" || path.startsWith("/owner/");
        });
        const active = owners.find((client) => client.url === url) ?? owners[0];
        if (active) {
          // 기존 창을 이동시키면 저장 전 작업 메모나 일정이 사라집니다.
          active.postMessage("ilro:owner-push-click");
          return active.focus();
        }
        return self.clients.openWindow(url);
      }),
  );
});
