# 구조

| 위치 | 역할 |
|---|---|
| `src/core/syntax.ts`, `src/core/browser-grammars.ts` | Tree-sitter 구문 트리와 언어별 WASM 문법 로딩 |
| `src/core/universal.ts`, `src/ui/project-profile.ts` | 파일 구조 및 기능 후보 추출, 버전별 분류와 검토 |
| `src/ui/repair-plan.ts` | 프로젝트별 문제와 수정·유지 조건 입력 |
| `src/ui/easy.ts`, `src/ui/views.ts` | 간편·상세 화면과 공통 탐색 |
| `src/core/experience.ts` | 신뢰된 예시의 파일·검사 기록 읽기와 격리 체험 |
| `src/core/import.ts` | 폴더·ZIP·공개 GitHub 파일 읽기와 제한 검증 |
| `src/core/compare.ts` | 파일·함수·참조 변경과 실행 전 코드 확인 |
| `src/core/results.ts`, `src/core/issues.ts` | 동일 조건 검사 비교, 문제와 코드 후보 연결 |
| `src/core/requests.ts` | 검사 근거로 편집 가능한 수정 요청 작성과 민감정보 가림 |
| `src/core/report.ts`, `src/core/visual.ts` | HTML 보고서와 화면 차이 비교 |
| `src/core/store.ts` | IndexedDB 프로젝트·설정 저장과 백업 |
| `runner/` | 신뢰한 정적 폴더의 Playwright 실행과 로컬 연결 |
| `public/experience/` | 직접 체험 예시, ZIP, 기대값, 실제 실행 결과 |

브라우저는 사용자 파일을 읽고 비교한다. 외부에 업로드한 파일을 메인 페이지에서 실행하지 않는다. 준비된 예시는 허용 목록에 있는 파일만 읽고, 별도의 출처 권한과 네트워크 접근이 없는 iframe에 표시한다. 로컬 실행기는 지정한 정적 폴더와 버전 ID만 연결한다. 연결 시 출처와 토큰을 확인한다.

화면 조작 기록은 예시 iframe의 창과 일회성 토큰을 검사한다. 수동 확인은 자동 검사 결과와 별도 기록으로 저장한다. 저장한 결과를 바탕으로 요청 문구를 만들며 외부 AI에 자동 전송하지 않는다.

## 자료 흐름

프로그램 등록 → 파일 비교 → 검사 결과 연결 → 발견된 문제 → 수정 요청 초안 → 수정 버전 검사 → 보고서 저장

순서도 원본은 [docs/flow.mmd](docs/flow.mmd)에 있다.
