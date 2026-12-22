import type {Bundle} from '../core/contracts.ts';
import type {Issue} from '../core/issues.ts';
import {explainIssue} from '../core/explanations.ts';
import {button, esc} from './components.ts';

export function issueCard(b:Bundle,before:string,after:string,i:Issue,compact=false) {
  const x=explainIssue(b,before,after,i);
  const state=i.kind==='manual'?'직접 입력 · 미검증':i.state==='new'?'수정 후 발견된 문제':i.state==='resolved'?'수정된 문제':'이전부터 확인된 문제';
  const tone=i.state==='new'?'danger':i.state==='resolved'?'good':'warn';
  const key='data-key="'+esc(i.key)+'"';
  return '<article class="issue-card"><div class="issue-card-top">'+
    (!compact?'<label class="issue-select"><input type="checkbox" data-select-issue="'+esc(i.key)+'" aria-label="'+esc(i.title)+' 선택"></label>':'')+
    '<div><span class="pill '+tone+'">'+esc(state)+'</span><h3>'+esc(x.headline)+'</h3></div></div>'+
    (!compact?'<p class="issue-expected"><strong>기대한 동작</strong> '+esc(x.expected)+'</p>':'')+
    (i.kind==='test'||i.kind==='manual'?'<div class="issue-compare"><div><strong>'+(i.kind==='manual'?'기대한 동작':'수정 전')+'</strong><p>'+esc(x.before)+'</p></div>'+
      '<div><strong>수정 후</strong><p>'+esc(x.after)+'</p></div></div>':'<p>'+esc(x.summary)+'</p>')+
    (!compact?'<p class="issue-next"><strong>확인할 부분</strong> '+esc(x.check)+'</p>':'')+
    '<div class="inline-actions">'+button('문제 발생 과정 보기','open-issue','file','secondary',key)+
    button('AI 수정 요청서 만들기','request-issue','copy','quiet',key)+'</div></article>';
}
