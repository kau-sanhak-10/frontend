# FE-14 · FE-20 고객 예약·문자 인증

## AI-13 예약 단계 연결

신규 시간 선택은 문의 상세가 `SCHEDULING`·`handlerMode=AI`·`nextAction=CHECK_SCHEDULE`일 때
허용한다. 여기서 Spring 상세의 `nextAction`은 문자열이다. 내부 AI 응답 객체를 직접 받지 않는다.
`COLLECTING`·오래된 판단·사장님 응대 상태에서는 시간 선택을 열지 않으며, 접수 내용을 다시
확인하는 버튼으로 최신 예약 단계를 불러온다. 참고 모델명이나 작업 유형 선택값을 새 필수값으로
추가하지 않는다.

후보 조회·최종 확정 직전에 문의를 재조회한다. 인계·추가 질문으로 바뀌면 해당 API를 호출하지
않는다. 재조회 실패도 성공이나 빈 후보로 표시하지 않는다. 응답을 못 받은 확정 요청은 같은
키·본문으로 재확인하며, 이미 예약이 연결된 경우에도 서버의 멱등 응답을 받을 수 있다.
동시 변경과 최신 일정·인증의 최종 검증은 Spring이 수행한다.

`node --test tests/customer-ai-booking.test.mjs`는 실제 HTTP 요청 대신 `fetch` 대역으로
단계 전환·인계 후 차단·응답 유실 후 같은 키 재확인을 검사한다. 실제 AI·Spring·DB·문자 발송
통합 완료를 뜻하지 않는다.

2026-11-25 로컬 검사: `npm run check`(단위 테스트 145개), `npm run build`, 기본 smoke 통과.
`tests/customer-live-booking.browser.mjs`는 Edge headless와 모의 API로 수집 중 차단 → 단계 다시
확인 → 시간 선택 → 인계 뒤 확정 차단 → 동일 요청 키 재확인과 기존 인증·조회·복구를 통과했다.
실제 Dev AI 왕복·DB 예약·문자 수신 검증은 별도다.

- 일반 업체 링크: 접수 내용 확인 → 방문 주소 검색·선택과 저장 → 서버가 준 시간 선택 → 저장된 방문 연락처 인증 → 최종 확정.
- 본인 예약 조회는 별도 문자 인증(`RESERVATION_LOOKUP`)을 거친다. 상담 복구 인증(`INQUIRY_ACCESS`)과 섞지 않는다. 토큰은 URL과 브라우저 저장소에 남기지 않는다.
- 결과 유실 시 동일 요청 키로 재확인하고, 시간 충돌 시 후보를 다시 조회한다. 확정과 알림 발송 결과를 구분한다. 문자 발송 실패·인증번호 불일치·만료·한도는 화면 상태로 구분한다.

## 공유 Dev 반영 순서

1. 테스트 환경에 프론트와 Spring의 최신 승인 버전이 반영됐는지 확인한다. 고객 인증·주소 검색·예약 확정·기존 예약 조회 API의 Dev 동작도 확인한다.
2. `CUSTOMER_BOOKING_ENABLED=true`는 예약·고객 인증 API를 검증할 테스트 환경에만 먼저 적용한다. 일반 접수·사진·시연 링크의 설정은 독립적이다.
3. `CUSTOMER_INQUIRY_RECOVERY_ENABLED`는 기본값 false를 유지한다. 백엔드가 번호 확인을 끝낸 문의만 목록과 토큰 발급 양쪽에서 허용하고, 비공개 테스트 업체에서 이를 확인한 뒤에만 켠다. UI 숨김 자체는 서버 접근을 차단하지 않는다.
4. 실제 문자 수신, 새 문의 주소 저장·후보·확정·조회, 다른 업체/번호 접근 차단, 예약 충돌·중복 요청을 팀 테스트 업체에서 확인한다. 인증번호·토큰은 증빙에 남기지 않는다.

로컬 검증은 `npm run check`, 운영 모드 빌드와 `tests/customer-live-booking.browser.mjs`를 사용한다. 브라우저 검사는 실제 고객 화면을 로컬 모의 API에 연결하며 문자나 외부 서비스를 호출하지 않는다. 로컬 서버는 35115 포트, 프론트 API 기준 주소는 `http://127.0.0.1:35116`으로 설정한다. 테스트에만 위 두 스위치와 `CUSTOMER_LIVE_ENABLED`를 켠다.

### 격리 Spring 브라우저 검증

전용 Docker 네트워크에서 Postgres와 Spring을 띄운다. Spring은 `SPRING_PROFILES_ACTIVE=local`, `AI_MODE=fake`, `DB_URL=jdbc:postgresql://<테스트-DB-컨테이너>/<테스트-DB>`로 설정하고 API 포트는 `127.0.0.1`에만 연결한다. 실행기는 Spring의 실제 DB 연결을 확인한 뒤 동일한 격리 DB에 가상 업체와 문의를 넣는다. 반복 실행으로 테스트 문자 한도에 걸리면 공유 DB나 제한 설정을 바꾸지 말고 깨끗한 테스트 DB를 사용한다.

아래 예시는 격리 Spring 포트 35261, 프론트 포트 35262를 사용한다. 프론트 실행 셸:

```powershell
$env:NEXT_PUBLIC_API_BASE_URL='http://127.0.0.1:35261'
$env:CUSTOMER_LIVE_ENABLED='true'
$env:CUSTOMER_BOOKING_ENABLED='true'
$env:CUSTOMER_INQUIRY_RECOVERY_ENABLED='true'
$env:OWNER_AUTH_PREVIEW_ENABLED='false'
npm.cmd run build
npm.cmd run start -- --hostname 127.0.0.1 --port 35262
```

검증 셸(필요하면 설치된 Playwright의 `index.mjs` 경로를 `PLAYWRIGHT_MODULE_PATH`에 지정):

```powershell
$env:ILRO_QA_WEB_PORT='35262'
$env:ILRO_QA_API_PORT='35261'
$env:ILRO_QA_API_CONTAINER='ilro-qa-dec08-api'
node tests/customer-booking-spring.browser.mjs --stage-safety
```

- 기본 시나리오: 접수·예약·본인 예약 조회·상담 복구, 예약 응답 유실 후 동일 요청 재확인, 같은 슬롯 동시 예약, 번호 변경 후 이전 인증 거절.
- `--owner-roundtrip`: 위 검증에 고객 날짜·주소 변경 요청 → 사장님 제안 → 고객 수락 및 같은 예약 취소를 추가한다.
- `--stage-safety`: 위 검증에 최종 문의 조회 **전** 이관은 프론트에서 차단, 조회 **후** 이관은 Spring에서 409로 차단하며 둘 다 예약 기록이 남지 않는지 추가한다.
- 세 환경 변수를 생략하면 기존 옵션별 로컬 포트·컨테이너 기본값을 사용한다. 고객 연락처는 가상이며 실제 문자·지도·AI 호출이나 실사용 테스트가 아니다.
