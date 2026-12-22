# 제공 파일과 배포

## 공개 사이트

[PatchScope](https://kangdongwon134001.github.io/patchscope-track02/)는 GitHub Pages에 정적 파일을 배포한다. `main`에 변경을 반영하면 `Publish PatchScope to Pages`가 단위 시험, 빌드, 배포를 실행한다. Actions에서 수동 실행도 가능하다.

## 파일 구분

- GitHub 저장소의 **Code → Download ZIP**은 소스 열람용이다. 실행 빌드와 설치된 의존성을 보장하지 않는다.
- 별도 `PatchScope.zip`은 `dist/`, `실행하기.cmd`, `serve.mjs`, `source/`, 사용 안내를 담는다. Node.js 22.18 이상을 설치하고 압축을 푼 후 실행한다. 기본 포트가 사용 중이면 실행기가 다음 빈 포트를 선택한다.
- 새 자동 검사를 위한 의존성과 Chromium은 `로컬검사준비.cmd`로 설치한다. 실행기 사용법은 [runner/README.md](runner/README.md)에 있다.
- Pages 빌드는 `npm run build`로 만든 `dist/`다. 이 폴더는 다른 웹 서버의 하위 경로에도 배치할 수 있다.
