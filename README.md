# PatchScope 프로그램 업데이트 검증실

수정 전후 소스를 비교하고, 사용자가 확인한 문제와 유지 조건을 모아 AI 수정 요청서를 작성하는 로컬 우선 도구입니다.

공개 사이트에서 [PatchScope 열기](https://kangdongwon134001.github.io/patchscope-track02/)

## 사용 순서

1. **예시로 체험하기**에서 Memora의 두 버전을 실행하고 그만하기 동작을 비교합니다. 저장된 검사 결과를 확인할 수 있습니다.
2. 내 프로그램은 **내 프로그램 비교하기**에서 이름과 수정 전후 버전을 등록합니다. 폴더, ZIP, 개별 파일, 공개 GitHub 저장소, 소스 붙여넣기를 지원합니다.
3. **변경 내용**에서 기능별 보기, 파일별 보기, 코드 비교를 확인합니다. 기능 후보는 사용자가 검토할 수 있습니다.
4. **문제 확인**에서 기대 동작과 실제 현상, 조작 순서를 기록하고 관련 코드 후보를 살펴봅니다.
5. **수정 요청**에서 고칠 문제와 유지할 기능을 선택합니다. 생성한 요청서를 복사하거나 저장할 수 있습니다. 외부 AI로 자동 전송하지 않습니다.
6. 수정본을 등록한 뒤 **결과 확인**에서 수정 전후 코드와 직접 확인한 결과를 비교합니다. 새 자동 기능 검사는 별도 로컬 실행 환경을 사용합니다.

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

`npm run test:four`는 Memora의 A·B·C-1·C-2를 Chromium에서 실행합니다. C-1은 되돌리기 버튼을 의도적으로 제거한 시험본입니다. 결과는 [네 버전 검사](evidence/memora-four-versions.json)에 저장됩니다. `npm run test:universal`은 여섯 독립 시험본의 등록과 기능 분리, 수정 요청서 작성을 확인합니다.

npm run package:release는 빌드한 사이트와 소스를 실행 패키지 ZIP으로 묶습니다. GitHub의 소스 ZIP은 빌드된 실행 패키지와 용도가 다릅니다.

## 선택형 AI 심층 분석

기본 비교, 수정 요청서 작성과 재검사는 API 키 없이 사용할 수 있습니다. AI 심층 분석은
OpenAI, Google Gemini, Anthropic Claude, 공개 HTTPS OpenAI 호환 API를 지원합니다.
AI 연결 설정에서 연결 프로그램 ZIP을 내려받고 Node.js 22.18 이상에서
AI연결시작.cmd를 실행합니다. 표시된 연결 코드, 포트, 개인 키를 화면에 입력하세요.
연결 테스트는 모델 목록을 확인합니다. 생성 권한은 실제 질문 전송 시 확인됩니다.
브라우저가 기기 내 연결 권한을 요청하면 허용하세요. 차단한 경우 사이트 설정에서
루프백 네트워크 권한을 확인하세요.

키는 로컬 연결 프로그램의 메모리에 보관하고 연결 해제 시 삭제합니다. 질문 전송 전에
범위, 제외 항목, 실제 전송 내용을 확인하고 동의해야 합니다. 인증정보 자동 탐지는
모든 형식을 포착하지 못하므로 미리보기를 검토하세요. 공급자에 따라 비용과 데이터
처리 조건이 다릅니다. 모델별 요금 안내는 화면에서 확인할 수 있습니다.

AI 답변의 파일·줄 참조는 전송한 자료와 대조합니다. AI가 제안한 파일은 직접 비교하고
다운로드한 뒤 별도 버전으로 등록합니다. 실행 여부와 원인은 사용자가 확인합니다.

공급자 연결 시험은 모의 응답을 사용합니다. 실제 API 이용 권한과 응답은 사용자 계정에서
별도로 확인해야 합니다. 빌드 후 `npm run test:ai`로 연결과 화면 시험을 실행합니다.
`npm run package:ai-bridge`로 배포용 연결 프로그램 ZIP을 갱신합니다.

## 제품 검증

`npm run test:product`는 신규 프로젝트 등록부터 C1·C2 재검사, 요청서 복사·저장, 프로젝트 전환까지 브라우저에서 확인합니다. `npm run test:viewports`는 10개 화면 크기와 접근성을 검사합니다.

`npm run verify:acceptance`에는 Python, Java, C 실행 환경이 필요합니다. Windows에서 C 컴파일러 경로는 `PATCHSCOPE_CC`로 지정할 수 있습니다. Zig는 `PATCHSCOPE_CC_MODE=zig`도 지정합니다. 별도 TypeScript 시험은 `npm run verify:holdout`으로 확인합니다.

검사 범위와 한계는 [제품 검증 기록](docs/PRODUCT_VERIFICATION.md)에 정리했습니다. 새 화면은 `npm run capture:simplified`로 저장합니다. 공개 사이트를 캡처할 때는 `PATCHSCOPE_URL`을 지정합니다.

## 배포

GitHub Actions의 **Publish PatchScope to Pages**가 시험과 빌드 후 dist를 배포합니다. 서버나 별도 API 키는 필요하지 않습니다.

빌드에는 버전 정보가 포함됩니다. 새 버전을 발견하면 작업 저장 후 갱신할 수 있도록 안내합니다. GitHub Pages가 이전 HTML을 캐시한 첫 접근에서는 기존 화면이 남을 수 있습니다. 이때 브라우저를 새로고침하면 됩니다. 갱신은 브라우저에 저장한 프로젝트를 삭제하지 않습니다.


## 기능별 재검사와 최종 품질 확인

Memora 예시는 옮긴 횟수 표시와 되돌리기를 각각 검사합니다. C-1은 그만하기와 횟수 표시가 정상이고 되돌리기가 누락된 시험본입니다. 예시에서 선택한 버전은 저장된 검사 결과 화면에도 유지됩니다.

- `npm run test:four`는 A·B·C-1·C-2의 실제 브라우저 동작을 검사합니다.
- `npm run verify:bike`와 `npm run verify:gallery`는 독립 Python 시험본의 계산과 기능 분류를 확인합니다.
- `npm run test:quality`는 버전 선택, 재검사, 요청서, 새로고침과 여섯 화면 크기를 확인합니다.
- `npm run verify:ai-network`는 실제 공급자의 모델 목록 경로에 의도적으로 잘못된 키를 보내 인증 거부를 확인합니다. 유효한 키의 생성 응답은 이 검사에 포함되지 않습니다.
- `npm run test:simplified`는 첫 화면, Memora 체험, 수정 요청, 수정본 비교와 독립 프로젝트 등록을 검사합니다.
