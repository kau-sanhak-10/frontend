import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

test("알림 탭은 작성 중인 사장님 화면을 바꾸지 않고 새 알림 안내만 띄운다", async () => {
  const origin = "https://ilro.example.test";
  const actions = [];
  const listeners = {};
  let windows = [
    {
      url: `${origin}/owner/visits/7`,
      postMessage: (message) => actions.push(message),
      focus: async () => actions.push("focus"),
      navigate: async () => actions.push("replaced"),
    },
  ];
  runInNewContext(
    readFileSync(new URL("../public/owner-sw.js", import.meta.url), "utf8"),
    {
      URL,
      self: {
        location: { origin },
        addEventListener: (name, listener) => {
          listeners[name] = listener;
        },
        clients: {
          matchAll: async () => windows,
          openWindow: async (url) => actions.push(url),
        },
        registration: {
          showNotification: async (title) => actions.push(title),
        },
      },
    },
  );
  async function emit(name, data) {
    let done;
    listeners[name]({
      ...data,
      waitUntil: (work) => {
        done = work;
      },
    });
    await done;
  }
  const notification = { close() {} };
  await emit("notificationclick", { notification });
  assert.deepEqual(actions, ["ilro:owner-push-click", "focus"]);
  windows = [];
  await emit("notificationclick", { notification });
  assert.equal(actions.at(-1), `${origin}/owner/notifications`);
  await emit("push", { data: { json: () => null } });
  assert.equal(actions.at(-1), "일로 · 새 업무 알림");
});
