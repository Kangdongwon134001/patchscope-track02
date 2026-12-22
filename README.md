# PatchScope · 프로그램 업데이트 검증실

웹 프로그램의 이전·이후 버전을 비교하고 같은 시험에서 새로 발생한 실패와 관련 코드 후보를 확인하는 개발 도구입니다.

## 사용하기

GitHub Pages에서 **시험 프로젝트 열기**를 누르면 퀴즈 또는 일정 메모의 예시를 확인할 수 있습니다. **새 프로젝트**에서는 폴더, ZIP, 공개 GitHub 저장소의 파일을 등록할 수 있습니다. 코드 비교, 테스트 센터, 문제 관리, 검증 보고서 순서로 살펴보세요.

프로젝트와 결과는 사용 중인 브라우저의 IndexedDB에 저장됩니다. 브라우저 데이터를 지우기 전에 보고서나 프로젝트 백업을 내보내세요. 공개 GitHub 파일 읽기는 인증 없이 동작하며 API 요청 제한을 받을 수 있습니다.

## 실행 범위

공개 화면은 코드 비교와 저장된 시험 결과 검토를 지원합니다. 새 기능 시험을 실행하려면 신뢰할 수 있는 정적 웹 프로젝트에 로컬 실행기를 사용해야 합니다. 브라우저는 업로드한 코드를 직접 실행하지 않습니다. 원인 후보는 재시험으로 확인해야 합니다.

## 로컬 개발

Node.js 22.18 이상을 사용합니다.

```powershell
npm ci --ignore-scripts
npm run dev
npm test
npm run build
npm run preview
```

브라우저 시험에는 Playwright Chromium 또는 `PATCHSCOPE_BROWSER`에 지정한 Chromium 계열 브라우저가 필요합니다. 로컬 실행기는 `runner/README.md`를 참고하세요. 설계와 제한은 `PRD.md`, `ARCHITECTURE.md`, `LIMITATIONS.md`에 정리되어 있습니다.

## 배포

GitHub Actions의 **Publish PatchScope to Pages** 워크플로를 실행하면 단위 시험과 빌드 후 `dist/`를 GitHub Pages에 배포합니다. 정적 빌드는 상대 경로를 사용합니다. 서버나 외부 데이터베이스는 연결하지 않습니다.
