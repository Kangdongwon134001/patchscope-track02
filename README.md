# PatchScope 프로그램 업데이트 검증실

수정 전후 소스를 비교하고, 사용자가 확인한 문제와 유지 조건을 모아 AI 수정 요청서를 작성하는 로컬 우선 도구입니다.

공개 사이트에서 [PatchScope 열기](https://kangdongwon134001.github.io/patchscope-track02/)

## 사용 순서

1. **내 프로그램 비교하기**에서 프로젝트 이름을 입력하고 A와 B를 등록합니다. 폴더, ZIP, 개별 파일, 공개 GitHub 저장소, 소스 붙여넣기를 지원합니다.
2. **프로젝트 구조 분석**에서 언어, 화면, 함수, 분석 범위와 제외 사유를 확인합니다.
3. **수정 조건**에서 분석한 기능 후보의 이름과 분류를 검토하고 수정·유지 조건을 고릅니다. 후보를 직접 추가하거나 제외할 수 있습니다.
4. **문제 직접 입력**에서 화면, 기대 동작, 현재 현상, 조작 순서와 오류 메시지를 기록합니다. 관련 코드 위치는 확인할 후보로 표시합니다.
5. **AI 수정 요청서 만들기**에서 내용을 검토하고 복사하거나 저장합니다. 외부 AI로 자동 전송하지 않습니다.
6. 수정본 C를 등록하고 **수정한 프로그램 다시 확인하기**에서 코드 변경과 직접 확인한 결과를 비교합니다.

## 분석 범위

HTML, CSS, JavaScript, TypeScript와 JSX·TSX, Vue, Python, Java, C, C++, C#에 Tree-sitter 구문 분석기를 사용합니다. 화면 문구, 이벤트 연결, 함수 호출, 경로, 주석, README와 테스트 참조를 기능 후보의 근거로 사용합니다. 결과는 사용자가 수정할 수 있습니다.

다른 텍스트 파일은 줄 단위로 비교합니다. 일부 언어는 제한적인 함수명 확인을 제공합니다. 실행 파일과 바이너리의 내부 동작은 분석하지 않습니다. 의존성, 빌드 결과, 미디어와 인증정보 파일은 기본 제외합니다. 정적 분석은 실행 성공을 보장하지 않습니다.

프로젝트는 브라우저의 IndexedDB에 저장합니다. 코드와 요청서는 자동으로 외부 AI에 전송하지 않습니다. 공유 전 인증정보가 남아 있는지 직접 확인하세요. GitHub 저장소 가져오기는 GitHub의 공개 API와 원문 요청을 사용하며 요청 제한을 받을 수 있습니다.

## 실행 검사

브라우저는 등록한 코드를 자동 실행하지 않습니다. 신뢰할 수 있는 정적 웹 프로젝트는 [로컬 실행기](runner/README.md)와 Playwright로 검사하고 결과를 가져올 수 있습니다. Python·Java·C 계열 프로젝트의 동작은 사용자가 직접 확인해 기록하세요. 실행 결과, 직접 확인 기록, 코드 근거는 구분됩니다.

## 개발 및 검증

Node.js 22.18 이상을 사용합니다.

    npm ci --ignore-scripts
    npm run dev
    npm test
    npm run build
    npm run test:universal

브라우저 시험에는 Playwright Chromium이 필요합니다. PATCHSCOPE_BROWSER로 실행 파일을 지정할 수 있습니다.

npm run verify:universal은 독립 시험 소스 6종을 실행합니다. Python, Java JDK, C++ 컴파일러가 필요합니다. Windows의 Python 실행기는 py를 기본 사용합니다. PATCHSCOPE_PYTHON, PATCHSCOPE_CXX로 실행 파일을 지정할 수 있습니다. Zig 실행 파일을 지정하면 C++ 컴파일에 사용합니다.

시험 결과는 [독립 시험 결과](evidence/universal-results.json)와 [공개 소스 분석 결과](evidence/public-source-results.json)에 있습니다. 공개 소스 결과는 지정 커밋의 정적 분석이며 실제 동작 시험은 포함하지 않습니다.

npm run package:release는 빌드한 사이트와 소스를 실행 패키지 ZIP으로 묶습니다. GitHub의 소스 ZIP은 빌드된 실행 패키지와 용도가 다릅니다.

## 배포

GitHub Actions의 **Publish PatchScope to Pages**가 시험과 빌드 후 dist를 배포합니다. 서버나 별도 API 키는 필요하지 않습니다.
