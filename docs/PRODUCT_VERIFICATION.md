# PatchScope 검증 기록

## 범위

기존 TypeScript/Vite 앱, IndexedDB 저장소, 웹 작업자와 실행기를 유지했다. 코드에서 찾은 기능 후보와 실제 실행 결과를 분리한다. 파일과 함수가 사라진 경우 재검사를 권하지만, 코드만으로 실행 오류를 확정하지 않는다.

## 독립 프로그램

`npm run verify:acceptance`는 생수 배송, 강의 시간표, 좌석 예약, 도서 대여, Python 매출 정산, Java 성적 관리, C 재고 관리, 이미지 분류 목록을 실행한다. 각 프로그램의 A·B·C1·C2 값을 별도 정답 파일과 비교한다. 분석 엔진에는 정답을 전달하지 않는다. JavaScript, Python, Java, C 실행 환경이 필요하다.

- [실행값 및 코드 근거](../evidence/acceptance-projects.json)
- [정답 데이터](../tests/acceptance-oracle.json)
- [개발에 사용하지 않은 TypeScript 대기열 시험](../evidence/holdout.json)
- [Memora 실제 브라우저 실행](../evidence/memora-four-versions.json)

C1은 원래 오류를 고친 후 추가 기능을 제거한 시험본이다. C2는 추가 기능도 남긴 시험본이다. 실제 실행값과 코드 근거는 각각 별도로 검사한다. 실행기를 연결하지 않은 새 프로젝트의 동작은 사용자 확인이 필요하다.

`npm run verify:report-cases`는 Memora의 그만하기 문제에서 이벤트 차단 변경 파일이 첫 코드 후보로 제시되는지도 확인한다. 이 순위는 조사할 위치를 제안하며 원인을 확정하지 않는다.

## 브라우저 검사

| 항목 | 검사 및 근거 |
|---|---|
| 01–10 | [작업 흐름](../evidence/product/product-workflow.json)에서 첫 화면, 예시 조작, 문제 입력, 코드, 유지 조건, 요청서 복사·저장을 검사 |
| 11–21 | C1·C2 등록, 누락 경고, ZIP·폴더·개별 파일, 프로젝트 전환·복원·이름 변경, 기능 추가·수정·제외·복원을 검사 |
| 22–24 | AI 설정 화면과 [모의 연결·실패·전송 동의 검사](../tests/ai-ui.mjs)를 실행. 실제 공급자 키로 생성 요청은 확인하지 못함 |
| 25–31 | 보고서 저장, 손상 ZIP, 한글 파일명, 신규 TypeScript, 테마, 모바일, 프로젝트 분리를 검사 |
| 32 | [배포 갱신 모의 검사](../tests/deployment-update.mjs)와 실제 공개 버전 갱신 검사를 구분 |
| 33 | 공개 주소에서 별도 브라우저 검사를 수행해야 함 |

`npm run test:viewports`는 10개 화면 크기에서 가로 넘침, 수정 조건과 대화상자 접근을 확인하고 데스크톱·모바일에서 axe 검사를 실행한다. 뒤로·앞으로 이동도 확인한다. [화면 크기 결과](../evidence/product/viewports.json)

`npm run test:simplified`는 첫 화면, 두 버전의 직접 조작, 문제 저장, 수정 요청서와 C-1·C-2 결과, 별도 Python 프로젝트 등록을 확인한다. `npm run capture:simplified`로 현재 화면을 저장한다. 공개 사이트는 `PATCHSCOPE_URL`로 지정한다. 검사 결과는 `PATCHSCOPE_EVIDENCE`로 저장 위치를 지정할 수 있다.

[모의 조작 비교](../evidence/experience/efficiency.json)는 페이지 이동, 클릭, 입력, 선택만 센다. 준비와 설치, 결과 읽기, 코드 검토, 실제 작업 시간은 측정하지 않는다.

## API 연결

공식 모델 목록과 생성 API 형식을 검토했다. 연결 테스트는 모델 목록을 확인하며 생성 권한은 실제 요청에서 확인한다. 테스트용 모의 응답은 유료 API 연결 성공의 근거가 아니다.

[실제 공급자 인증 거부 검사](../evidence/ai-network-verification.json)는 의도적으로 잘못된 키를 사용했다. 유효한 개인 키의 생성 응답은 검증하지 않았다.

- [OpenAI API](https://platform.openai.com/overview)
- [Gemini 모델 목록](https://ai.google.dev/api/models) 및 [콘텐츠 생성](https://ai.google.dev/api/generate-content)
- [Claude 모델 목록](https://platform.claude.com/docs/en/api/models/list) 및 [메시지 생성](https://platform.claude.com/docs/en/api/messages/create)
