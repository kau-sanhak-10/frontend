import type { NextConfig } from "next";

// 모든 페이지 응답에 붙는 보안 헤더 (CSP는 화면이 깨질 수 있어 제외)
const securityHeaders = [
  // 다른 사이트가 우리 화면을 iframe으로 못 띄우게 (클릭재킹 방지)
  { key: "X-Frame-Options", value: "DENY" },
  // 브라우저가 파일 종류를 멋대로 추측하지 않게
  { key: "X-Content-Type-Options", value: "nosniff" },
  // 외부로 이동할 때 주소 전체(접수 링크 토큰 등) 대신 도메인만 넘기게
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

const nextConfig: NextConfig = {
  agentRules: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
