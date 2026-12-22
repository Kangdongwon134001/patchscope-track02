# 프로그램 업데이트 검증실 PatchScope

업데이트한 프로그램, 이전처럼 잘 작동할까요?

생성형 AI로 만든 정적 웹 프로그램의 수정 전후 파일과 같은 기능의 검사 결과를 비교합니다. 발견된 문제의 근거를 확인하고, AI에 전달할 수정 요청을 편집한 뒤 수정 완료 버전을 다시 검사할 수 있습니다.

## 바로 사용하기

[공개 사이트](https://kangdongwon134001.github.io/patchscope-track02/)에서 **예시 프로그램으로 체험하기**를 선택하세요. Memora, 일정 메모, 간단 계산기는 직접 조작할 수 있습니다. 화면 조작 기록과 저장된 자동 검사 결과는 별도로 표시합니다.

직접 만든 프로그램은 **내 프로그램 비교하기**에서 수정 전후 폴더, ZIP, 개별 파일 또는 공개 GitHub 저장소를 등록합니다. 파일 비교와 실행 전 코드 확인은 브라우저에서 수행합니다. **발견된 문제 → 문제 직접 입력**에서 현상을 기록하고 관련 변경 줄을 살펴볼 수 있습니다. **수정 조건**에서 기존 기능과 추가 기능, 수정할 파일과 유지할 파일을 고릅니다. 생성한 요청은 직접 검토해 AI에 전달합니다. **수정한 프로그램 다시 확인하기**에서 A·B·C 결과와 파일 조건을 확인합니다. 새 자동 검사에는 **기능 검사 → 자동 검사 실행기 연결**에서 받은 로컬 실행기가 필요합니다.

자세한 순서는 [비전공자용 사용 방법](사용방법.md)을 참고하세요.

## 개발 환경

Node.js 22.18 이상이 필요합니다. 브라우저 검사는 Playwright Chromium 또는 `PATCHSCOPE_BROWSER`에 지정한 Chromium 계열 브라우저를 사용합니다.

```powershell
npm ci --ignore-scripts
npm run dev
npm test
npm run build
npx playwright install chromium
npm run test:experience
npm run test:experience-workflow
```

`npm run examples:verify-experience`는 저장소에 포함된 신뢰된 예시 3개의 3개 버전을 다시 실행하고 실제 결과를 갱신합니다. 기대값은 각 예시의 `expected.json`에 있습니다. 선택적으로 예시 ID를 인자로 전달할 수 있습니다.

## 실행과 보관

- 업로드한 사용자 코드는 사이트에서 실행하지 않습니다. 새 기능 검사는 [로컬 실행기 안내](runner/README.md)에 따라 신뢰한 정적 웹 폴더에서 실행하세요.
- 연결 코드와 소스는 외부 AI로 자동 전송하지 않습니다. 수정 요청의 민감정보 자동 가림은 최선의 시도이며 복사 전에 직접 확인해야 합니다.
- 작업은 브라우저의 IndexedDB에 저장됩니다. 브라우저 데이터를 지우기 전에 프로젝트 백업 또는 HTML 보고서를 저장하세요.
- 공개 GitHub 읽기는 요청 제한을 받을 수 있습니다. 비공개 저장소, 서버 빌드, 데이터베이스 연동은 자동 실행하지 않습니다.

## 문서

- [제품 요구사항](PRD.md)
- [구조](ARCHITECTURE.md)
- [기존 도구 조사](RESEARCH.md)
- [테스트 결과](TEST_REPORT.md)
- [개발 및 수정 기록](DEVELOPMENT_LOG.md)
- [현재 제한](LIMITATIONS.md)
- [제공 파일과 배포](DELIVERY.md)

## Pages 배포

`main`에 반영하면 GitHub Actions가 단위 시험과 빌드를 수행하고 `dist`를 Pages에 배포합니다. Actions의 **Publish PatchScope to Pages**에서 수동 실행도 가능합니다. 빌드는 상대 경로를 사용합니다.
