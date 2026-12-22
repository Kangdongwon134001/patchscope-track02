import type {UniversalAnalysis} from '../core/universal.ts';
import {esc} from './components.ts';
export function profileView(a?:UniversalAnalysis) {
  if(!a)return '';
  const side=(p:UniversalAnalysis['before'],label:string)=>'<section><h3>'+label+'</h3><p><strong>'+esc(p.name)+'</strong></p>'+
    '<p>언어 · '+esc(p.languages.join(', ')||'전용 구문 분석 없음')+'</p><p>환경 · '+esc(p.frameworks.join(', ')||'확인되지 않음')+'</p>'+
    '<p>전체 '+p.total+'개 · 읽은 텍스트 '+p.readable+'개 · 구문 분석 '+p.analyzed+'개</p>'+
    '<p>함수 '+p.functions+'개 · 클래스 '+p.classes+'개 · 화면 입력 '+p.inputs+'개 · 연결 '+p.bindings+'개</p>'+
    '<p>주요 폴더 · '+esc(p.folders.join(', ')||'없음')+'</p><p>시작 파일 · '+esc(p.entries.join(', ')||'확인 필요')+'</p>'+
    '<p>화면 파일 · '+esc(p.screens.slice(0,15).join(', ')||'확인되지 않음')+'</p>'+
    '<p>저장·불러오기 표현 · '+esc(p.storage.join(', ')||'확인되지 않음')+'</p><p>API 표현 · '+esc(p.api.join(', ')||'확인되지 않음')+'</p>'+
    '<details><summary>분석 범위 및 제외 사유</summary>'+p.methods.map(m=>'<p><code>'+esc(m.path)+'</code> · '+esc(m.method)+(m.reason?' · '+esc(m.reason):'')+'</p>').join('')+
    p.excluded.map(m=>'<p><code>'+esc(m.path)+'</code> · '+esc(m.reason)+'</p>').join('')+'</details></section>';
  return '<section class="easy-panel project-profile"><h2>프로젝트 구조 분석</h2><div class="profile-grid">'+
    side(a.before,'수정 전')+side(a.after,'수정 후')+'</div></section>';
}
