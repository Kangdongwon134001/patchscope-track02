# 화면 설계 검토

공개된 공식 문서와 제품 화면 설명을 참고했다. 로그인 후 화면은 직접 확인한 것으로 간주하지 않는다. 각 제품의 시각 자산은 복제하지 않고 정보 구조를 적용한다.

| 자료 | 적용한 판단 |
|---|---|
| [Linear](https://linear.app/) | 작업 공간과 기능별 탐색을 분리한다. |
| [GitHub Desktop](https://desktop.github.com/) 및 [코드 검토](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests) | 변경 파일과 줄 위치를 근거로 제시한다. |
| [Vercel 프로젝트](https://vercel.com/docs/projects) | 프로젝트를 선택한 뒤 버전과 상태를 확인한다. 로그인 대시보드는 확인하지 않았다. |
| [Raycast](https://www.raycast.com/) | 짧은 동작 이름과 키보드 접근을 사용한다. |
| [Sentry 이슈 상세](https://docs.sentry.io/product/issues/issue-details/) | 문제 현상과 근거를 같은 맥락에서 확인한다. |
| [VS Code](https://code.visualstudio.com/docs/sourcecontrol/overview) | 변경 파일과 코드 비교로 이동한다. |
| [Notion](https://www.notion.com/) | 긴 설명을 접어서 필요한 때 펼칠 수 있게 한다. |
| [PostHog](https://posthog.com/) | 측정 결과와 아직 확인하지 못한 항목을 구분한다. |

화면은 짙은 탐색 영역, 밝은 본문, 한 가지 강조색으로 구성한다. 상태는 색상과 문구를 함께 표시한다. 좁은 화면에서는 탐색을 펼쳐 사용한다. 코드 분석 근거와 실행 결과에는 서로 다른 표시를 사용한다.
