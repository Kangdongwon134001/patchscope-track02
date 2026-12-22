import {describe,expect,test} from 'vitest';
import {userError} from '../src/core/messages.ts';

describe('사용자 오류 안내',()=>{
  test('파일 형식과 네트워크 문제에 다음 행동을 안내한다',()=>{
    expect(userError(new SyntaxError('Unexpected token'))).toContain('JSON');
    expect(userError(new TypeError('Failed to fetch'))).toContain('인터넷 연결');
    expect(userError(Object.assign(new Error('issues: []'),{name:'ZodError'}))).toContain('검사 정보');
  });
  test('알려진 안내는 유지하고 내부 예외는 그대로 노출하지 않는다',()=>{
    expect(userError(new Error('ZIP을 읽지 못했습니다.'))).toBe('ZIP을 읽지 못했습니다.');
    expect(userError(new Error('Cannot read properties of undefined'))).not.toContain('undefined');
  });
});
