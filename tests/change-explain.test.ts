import {describe,expect,it} from 'vitest';
import {changeEvidence} from '../src/core/change-explain.ts';

describe('변경 코드 설명',()=>{
  const before='def calculate(hours):\n    return hours * 1200\n';
  const after='def calculate(hours):\n    return hours + 1200\n';
  it('명시한 입력값으로 변경 전후 계산을 비교한다',()=>{
    const result=changeEvidence(before,after,2,'after','2시간 대여 시 2,400원');
    expect(result?.explanation).toContain('변경 전 2,400, 변경 후 1,202');
    expect(result?.before).toBe('return hours * 1200');
  });
  it('서로 다른 입력값이 있으면 계산 예시를 만들지 않는다',()=>{
    const result=changeEvidence(before,after,2,'after','2시간 또는 3시간');
    expect(result?.explanation).toContain('곱셈에서 덧셈');
    expect(result?.explanation).not.toContain('기준 계산값');
  });
  it('실행 원인으로 단정할 수 없는 변경은 위치만 반환한다',()=>{
    expect(changeEvidence('foo = bar','foo = baz',1)).toBeUndefined();
  });
});
