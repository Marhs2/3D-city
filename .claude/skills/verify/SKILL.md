---
name: verify
description: 게임을 실제 브라우저에서 열어 PC와 모바일로 플레이하고 스크린샷으로 확인한다. index.html이나 assets를 바꾼 뒤, 완료라고 말하거나 커밋하기 전에 반드시 사용한다.
---

# 빈 거리 검증

1. 저장소 루트에서 실행한다. GPU가 없는 환경에서는 1분 30초쯤 걸린다.

   ```bash
   node .claude/skills/verify/verify.cjs
   ```

   `Cannot find module 'playwright'`가 나오면 먼저 설치한다: `npm install --no-save playwright && npx playwright install chromium`

2. `FAIL`이 있으면 원인을 고치고 다시 실행한다. 검사를 지우거나 기준을 낮춰서 통과시키지 않는다.
3. 마지막 줄에 나온 폴더의 스크린샷 6장을 모두 열어 직접 본다. 스크립트는 빈 화면만 잡는다. 깨진 텍스처, 공중에 뜬 물체, 겹치거나 잘린 글자는 눈으로 찾는다.
4. 이번에 바꾼 기능이 검사에 없으면 `verify.cjs`에 검사를 추가하고 통과시킨다.
5. 결과를 보고할 때 통과와 실패 수, 직접 본 스크린샷, 확인하지 못한 것을 적는다.

## 알아 둘 것

- 주소에 `#debug`를 붙이면 `window.city`로 플레이어(`player`), 총(`gun`), 적(`foes`), 상태(`state`)를 읽고 바꿀 수 있다.
- 조작 검사 중에는 그리기를 멈춘다. 프레임 속도, 소리, 실제 휴대폰 동작은 확인하지 못하므로, 이것을 바꿨으면 사용자에게 확인이 필요하다고 말한다.
