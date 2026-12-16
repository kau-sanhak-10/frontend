import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { setTimeout } from "node:timers/promises";

// 빌드된 초기 화면의 경로·링크·설치 자산 확인. 실제 인증·예약 검증과는 별개다.
const listener = createServer();
await new Promise((resolve, reject) => {
  listener.once("error", reject);
  listener.listen(0, "127.0.0.1", resolve);
});
const port = listener.address().port;
await new Promise((resolve) => listener.close(resolve));
const server = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "start",
    "--hostname",
    "127.0.0.1",
    "--port",
    String(port),
  ],
  {
    cwd: process.cwd(),
    env: {
      ...process.env,
      CUSTOMER_PREVIEW_ENABLED: "false",
      CUSTOMER_LIVE_ENABLED: "false",
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
let logs = "";
server.stdout.on("data", (chunk) => (logs += chunk));
server.stderr.on("data", (chunk) => (logs += chunk));
const base = `http://127.0.0.1:${port}`;

try {
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error(logs);
    try {
      ready = (await fetch(base)).ok;
    } catch {
      // 서버 시작 중 연결 거절만 재시도한다.
    }
    if (ready) break;
    await setTimeout(200);
  }
  assert.ok(ready, `초기 화면 서버 시작 실패: ${logs}`);
  const home = await (await fetch(base)).text();
  assert.match(home, /<html[^>]*lang="ko"/);
  assert.match(home, /name="viewport"/);
  assert.match(home, /href="\/manifest.webmanifest"/);
  assert.match(home, /href="\/owner\/login"/);
  assert.doesNotMatch(home, /개발 환경|href="\/(admin|owner\/account)"/);
  assert.doesNotMatch(
    home.match(/<header.*?<\/header>/s)?.[0] ?? "",
    /\/customer/,
  );
  {
    assert.ok(home.includes('href="/customer"'), "customer 진입 링크 누락");
    const response = await fetch(`${base}/customer`);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /접수 링크를 확인해 주세요/);
    assert.ok(html.includes('href="/"'), "customer 홈 복귀 링크 누락");
    assert.doesNotMatch(html, /개발 홈|후속 작업|href="\/customer\/preview"/);
  }
  // 운영 관리는 FE-19에서 실제 화면(운영자 로그인 필요)으로 바뀌어 화면 진입만 확인한다.
  for (const path of ["/admin", "/admin/login"]) {
    const response = await fetch(`${base}${path}`);
    assert.equal(response.status, 200, `${path} 진입 실패`);
    assert.ok(
      (await response.text()).includes("운영 관리"),
      `${path} 화면 구분 실패`,
    );
  }
  // 사장님 홈은 FE-06에서 실제 화면으로 바뀌어 미구현 문구 대신 화면 진입만 확인한다.
  assert.equal((await fetch(`${base}/owner/login`)).status, 200);
  const ownerResponse = await fetch(`${base}/owner`);
  assert.equal(ownerResponse.status, 200);
  assert.ok(
    (await ownerResponse.text()).includes("<title>오늘 | 일로</title>"),
    "owner 홈 화면 구분 실패",
  );
  assert.equal((await fetch(`${base}/unknown-role`)).status, 404);
  assert.equal((await fetch(`${base}/customer/preview`)).status, 404);
  assert.equal((await fetch(`${base}/customer/${"a".repeat(43)}`)).status, 404);
  assert.equal(
    (await fetch(`${base}/customer/consultation-preview`)).status,
    404,
  );
  assert.equal(
    (await fetch(`${base}/customer/consultation-preview?scene=chat`)).status,
    404,
  );
  assert.equal(
    (await fetch(`${base}/customer/preview?state=ready`)).status,
    404,
  );
  const manifest = await (await fetch(`${base}/manifest.webmanifest`)).json();
  assert.equal(manifest.start_url, "/owner");
  assert.equal(manifest.display, "standalone");
  for (const icon of manifest.icons) {
    const response = await fetch(new URL(icon.src, base));
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /^image\//);
  }
  console.log(
    "FE-01 통과: 역할별 진입·홈 복귀·404·모바일 viewport·manifest·설치 아이콘",
  );
} finally {
  if (server.exitCode === null) {
    server.kill();
    await new Promise((resolve) => server.once("exit", resolve));
  }
}
