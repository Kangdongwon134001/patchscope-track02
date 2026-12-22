import {describe,expect,test} from 'vitest';
import {newBundle,scenarioSchema,type RunResult} from '../src/core/contracts.ts';
import {makeFixRequest,redact} from '../src/core/requests.ts';
import type {Issue} from '../src/core/issues.ts';

describe('수정 요청서',()=>{
  test('실행 근거와 재검사 조건을 포함하고 코드 포함은 선택한다',()=>{
    const b=newBundle('Memora');
    b.versions=[{id:'old',label:'수정 전',createdAt:'',origin:'시험',files:[]},
      {id:'new',label:'오류 포함',createdAt:'',origin:'시험',files:[{path:'app.js',bytes:20,hash:'abc',text:'function stop(){ return 1; }'}]}];
    const sc=scenarioSchema.parse({id:'stop',name:'그만하기 버튼',expectation:'시작 화면이 표시됩니다.',
      viewport:{width:1366,height:768},steps:[{id:'check',action:'visible',target:'#start',value:'',label:'시작하기 버튼',timeoutMs:2000}]});
    b.scenarios=[sc];
    const run=(versionId:string,status:'pass'|'fail'):RunResult=>({schema:1,kind:'patchscope-run',versionId,
      createdAt:'',environment:'시험',durationMs:1,cases:[{id:sc.id,name:sc.name,signature:'same',status,durationMs:1,
        steps:[{id:'check',status,durationMs:1,message:''}],incidents:[]}]});
    b.runs=[run('old','pass'),run('new','fail')];
    const issue:Issue={key:'test:stop',title:'그만하기 버튼',kind:'test',priority:'high',file:'app.js',line:1,
      evidence:'시험 결과',state:'new',scenario:'stop'};
    const text=makeFixRequest(b,'old','new',[issue]);
    for(const phrase of ['프로그램명: Memora','그만하기 버튼','[기존 정상 동작]','시작 화면이 표시됩니다.',
      '표시 여부를 확인하지 못했습니다','[문제 재현 방법]','app.js:1','[수정 요구사항]','[수정 완료 조건]','[유지할 기능]'])expect(text).toContain(phrase);
    expect(text).not.toContain('function stop');
    expect(makeFixRequest(b,'old','new',[issue],true)).toContain('function stop');
  });
  test('공유 전에 알려진 인증정보를 가린다',()=>{
    expect(redact('api_key=secretvalue user@example.com')).not.toContain('secretvalue');
    expect(redact('api_key=secretvalue user@example.com')).not.toContain('user@example.com');
  });
});
