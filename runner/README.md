# 로컬 실행기

## 화면 조작 기록

신뢰하는 정적 웹 폴더에서 브라우저를 열어 클릭과 입력·선택 동작을 시나리오로 기록할 수 있다.

~~~powershell
npm run record -- --trust --root public/examples/tasks/before --out recorded.json --name "일정 추가"
~~~

브라우저에서 조작한 뒤 터미널에서 Enter를 누르면 저장한다. 테스트 센터의 시나리오 가져오기에서 파일을 연다. 기본적으로 입력값은 저장하지 않는다. 입력값을 포함하려면 `--capture-values`를 명시한다. 비밀번호 입력은 수집하지 않는다. 저장한 단계의 선택자와 입력값을 검토하고 텍스트·표시 여부 등의 기대 결과를 편집기에서 추가한다. 주소창 이동과 프레임 내부 조작은 기록하지 않는다. Chromium 설치가 필요하며 `--browser-path`로 실행 파일을 지정할 수 있다.

실행기는 지정한 정적 웹 폴더에 대해서만 로컬 HTTP 서버를 열고 Playwright로 시나리오를 수행한다. 서버 애플리케이션의 빌드 명령은 실행하지 않는다. 외부 네트워크와 서비스 워커를 차단하고 브라우저 샌드박스를 사용한다. 운영체제 수준 격리까지 제공하지 않으므로 신뢰할 수 없는 코드는 별도 가상 머신이나 적절히 격리한 컨테이너에서 다룬다.

## 명령줄

~~~powershell
npx playwright install chromium
npm run runner -- --trust --root public/examples/tasks/before --scenarios evidence/verification/tasks-scenarios.json --version before --out result.json --repeat 2 --screenshots screenshots
~~~

시나리오는 테스트 센터에서 JSON으로 저장할 수 있다. 출력 JSON은 테스트 센터에서 버전에 연결한다. 반복은 1~10회다. 실행 시점의 예외, 콘솔 오류, 요청 실패, 화면 넘침 후보, 스크린샷과 요소 위치를 기록한다. 위치 비교는 최대 150개의 버튼·링크·입력 요소를 대상으로 한다. 식별자가 없는 요소는 순서로 연결되므로 검토가 필요하다.

## 화면 연결

~~~powershell
npm run bridge -- --trust --before-root "이전정적폴더" --after-root "이후정적폴더" --before-id BEFORE_ID --after-id AFTER_ID --origin http://127.0.0.1:4173
~~~

버전 ID는 화면에 표시된 값과 같아야 한다. 허용 출처와 연결 코드를 확인한 요청만 처리한다. 연결 코드는 해당 실행 중에만 사용하고 공유하지 않는다. 브라우저의 사설 네트워크 정책으로 연결이 막히면 명령줄 결과를 가져온다.

## 컨테이너 구성

runner/Dockerfile과 runner/seccomp_profile.json을 제공한다. Docker가 없는 개발 환경에서 컨테이너 빌드와 실행은 검증하지 못했다. Linux 사용자 네임스페이스와 Docker 보안 설정은 호스트 환경에 따라 확인해야 한다. 신뢰한 예제의 실행 절차는 다음과 같다.

~~~powershell
docker build -f runner/Dockerfile -t patchscope-runner .
New-Item -ItemType Directory -Path out -Force
docker run --rm --init --network none --read-only --tmpfs /tmp --tmpfs /home/node --shm-size 1g --cap-drop ALL --security-opt no-new-privileges --security-opt "seccomp=$((Resolve-Path runner/seccomp_profile.json).Path)" --mount "type=bind,source=$((Resolve-Path public/examples/tasks/before).Path),target=/target,readonly" --mount "type=bind,source=$((Resolve-Path evidence/verification/tasks-scenarios.json).Path),target=/scenarios.json,readonly" --mount "type=bind,source=$((Resolve-Path out).Path),target=/out" patchscope-runner --trust --root /target --scenarios /scenarios.json --version before --out /out/result.json
~~~

호스트의 출력 폴더는 컨테이너의 node 사용자가 쓸 수 있어야 한다. 실행 전 필요한 자료만 마운트한다.
