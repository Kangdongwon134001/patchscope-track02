# 기존 도구 조사

2026년 12월 22일 공식 문서를 기준으로 비교했다. 제품 기능은 문서에 근거한 조사이며, 유료 기능 전체를 직접 시험하지는 않았다. PatchScope의 동작은 저장소에 기록된 테스트 결과를 기준으로 구분했다.

| 도구 | 주 사용자와 확인 방법 | 시작할 때 준비할 것 | PatchScope와의 관계 |
|---|---|---|---|
| Git | 개발자가 커밋과 작업 트리의 차이를 diff로 확인한다. 기능 실행은 별도 명령이 필요하다. | 로컬 저장소, 커밋 또는 비교할 파일 | PatchScope는 커밋 없이 등록한 파일도 비교한다. Git의 이력 관리 기능은 대체하지 않는다. |
| GitHub Compare | 저장소에서 브랜치·커밋 차이를 비교한다. | 저장소와 비교 참조 | 공개 저장소를 읽을 수 있으며 ZIP과 폴더도 받는다. 저장소 협업 기능은 제공하지 않는다. |
| GitHub Pull Requests | 변경 파일과 검토 의견, 상태 검사를 한 요청에서 확인한다. | 저장소, 브랜치, PR | PR 없이 비교할 수 있다. 리뷰와 병합은 GitHub에서 수행한다. |
| GitHub Actions | 워크플로의 작업으로 테스트를 실행하고 로그를 확인한다. | 저장소의 YAML, 실행 환경, 테스트 명령 | Actions로도 자동 검사가 가능하다. PatchScope는 준비된 동작과 로컬 실행 결과를 같은 화면에서 비교한다. |
| Playwright | 브라우저를 제어하고 locator와 assertion으로 기능을 검사한다. | Node.js, 패키지와 브라우저, 테스트 코드 | PatchScope 로컬 실행기가 Playwright를 사용한다. 새 실행에는 동일하게 브라우저와 실행 환경이 필요하다. |
| Playwright Codegen | 브라우저 조작을 기록해 테스트 코드를 만들고 locator를 제안한다. | 실행 가능한 사이트와 Playwright 환경 | PatchScope는 준비된 예시에서 클릭을 기록하고 확인할 문구를 추가한다. 범용 Codegen의 코드 생성 기능을 대체하지 않는다. |
| Playwright Trace Viewer | 실행 trace의 단계, 화면, 네트워크 등 기록을 살핀다. | trace를 남긴 테스트와 기록 파일 | PatchScope는 저장된 단계 결과와 변경 후보를 연결한다. trace 전체 탐색은 Playwright에서 확인한다. |
| Cypress | 개발자가 E2E·컴포넌트 테스트를 작성하고 실행 중 상태를 살핀다. | Cypress 설치, 테스트와 대상 앱 | 코드와 실행 결과를 함께 검토할 수 있다. PatchScope는 비전공자를 위한 기본 흐름과 수정 요청 초안을 제공한다. |
| Sentry | 운영 중 수집한 오류와 성능 이슈의 상세, 이벤트와 관련 정보를 검토한다. | SDK 또는 연동, 프로젝트와 수집 데이터 | 운영 오류 수집은 지원하지 않는다. PatchScope는 사용자가 준비한 버전의 검사 결과에 집중한다. |
| Percy | 스냅샷의 시각적 차이를 비교하고 검토한다. | 프로젝트, 테스트 또는 캡처 연동과 계정 설정 | PatchScope는 가져온 이미지와 로컬 실행 화면의 차이를 비교한다. 클라우드 시각 테스트는 제공하지 않는다. |
| Chromatic | UI의 시각·상호작용 테스트와 검토를 CI에 연결한다. | Storybook 등 대상 구성과 프로젝트 설정 | PatchScope는 Storybook을 요구하지 않는다. 컴포넌트 협업과 시각 테스트 인프라는 별도 도구가 적합하다. |
| Selenium | WebDriver로 브라우저를 제어하는 테스트를 작성한다. | 드라이버·라이브러리와 테스트 작성 환경 | 범용 브라우저 자동화 도구다. PatchScope는 제한된 정적 웹 기능을 쉬운 화면으로 연결한다. |

## 적용 범위

예시 파일은 격리된 화면에서 바로 조작할 수 있다. 사용자 파일은 브라우저에서 읽고 정적으로 비교하며 실행하지 않는다. 새로운 자동 검사는 로컬 실행기와 신뢰할 수 있는 정적 웹 폴더가 필요하다. 코드 위치는 일치 경로나 문자열에 근거한 후보이며 결함의 원인을 확정하지 않는다. AI 요청은 검사 자료로 만든 편집 가능한 초안이며 외부 AI를 자동 호출하지 않는다.

## 공식 문서

- [Git 기록](https://git-scm.com/book/en/v2/Git-Basics-Recording-Changes-to-the-Repository), [git diff](https://git-scm.com/docs/git-diff)
- [GitHub 브랜치 비교](https://docs.github.com/en/pull-requests/reference/branches), [Pull Requests](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/proposing-changes-to-your-work-with-pull-requests/about-pull-requests), [Actions 시작](https://docs.github.com/en/actions/get-started)
- [Playwright 설치](https://playwright.dev/docs/intro), [테스트 작성](https://playwright.dev/docs/writing-tests), [Codegen](https://playwright.dev/docs/codegen), [Trace Viewer](https://playwright.dev/docs/trace-viewer)
- [Cypress 소개](https://docs.cypress.io/app/get-started/why-cypress), [설치](https://docs.cypress.io/app/get-started/install-cypress)
- [Sentry 이슈 상세](https://docs.sentry.io/product/issues/issue-details/)
- [Percy](https://www.browserstack.com/docs/percy), [Chromatic](https://www.chromatic.com/docs/), [시작하기](https://www.chromatic.com/docs/quickstart/)
- [Selenium](https://www.selenium.dev/documentation/)
