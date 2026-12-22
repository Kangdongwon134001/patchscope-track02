const test=require('node:test'), assert=require('node:assert/strict'), Q=require('./core.js');
test('물 옮기기는 색과 용량을 지키고 원본을 보존한다',()=>{
  const b=[[0,1],[1,0],[]], next=Q.pour(b,2,0,2);
  assert.deepEqual(next,[[0],[1,0],[1]]);assert.deepEqual(b,[[0,1],[1,0],[]]);
  assert.equal(Q.pour(b,2,0,1),null);assert.equal(Q.pour(b,2,0,0),null);
});
test('완료 판정과 힌트',()=>{
  assert.equal(Q.solved([[0,0],[1,1],[]],2),true);assert.equal(Q.solved([[0],[1,1],[]],2),false);
  for(const n of [1,2,3]){const b=Q.waterBoard(n);const h=Q.hint(b.bottles,b.capacity);assert.ok(h && Q.pour(b.bottles,b.capacity,h.from,h.to));}
  const board=Q.waterBoard(3);let b=board.bottles;
  for(let i=0;i<40&&!Q.solved(b,board.capacity);i++){const h=Q.hint(b,board.capacity);assert.ok(h);b=Q.pour(b,board.capacity,h.from,h.to);}
  assert.ok(Q.solved(b,board.capacity));
  for(let level=1;level<=3;level++)for(let variant=0;variant<12;variant++){
    const board=Q.waterBoard(level,variant);let b=board.bottles;
    assert.deepEqual(Q.waterBoard(level,variant),board);
    for(let i=0;i<40&&!Q.solved(b,board.capacity);i++){
      const h=Q.hint(b,board.capacity);assert.ok(h);b=Q.pour(b,board.capacity,h.from,h.to);
    }
    assert.ok(Q.solved(b,board.capacity));
  }
});
test('예시 데이터의 분석 결과',()=>{
  const g=Q.summarize(Q.demo());assert.equal(g.length,3);assert.equal(g[0].n,10);assert.equal(g[0].withErrors,7);
  assert.match(g[0].suggestion,/낮은 난이도/);assert.equal(g[1].completed,8);assert.equal(g[2].abandoned,2);
  const lowest=Q.demo().slice(0,10).map(r=>({...r,level:1}));
  assert.match(Q.summarize(lowest)[0].suggestion,/1단계 안내/);
});
test('기록이 적으면 경향을 단정하지 않는다',()=>{
  const rows=Q.demo().slice(0,3);assert.match(Q.summarize(rows)[0].suggestion,/5회 미만/);assert.equal(Q.trends(rows)[0].recent,null);
});
test('같은 설정에서 처음과 최근 3판을 비교한다',()=>{
  const rows=Q.demo().slice(0,6);const t=Q.trends(rows)[0];assert.equal(t.n,6);assert.equal(t.early.errors,3);assert.equal(t.recent.errors,3);
});
test('잘못된 기록과 중복을 거부하고 추가 필드는 제거한다',()=>{
  const r=Q.demo()[0];assert.throws(()=>Q.cleanRecords([r,r]));assert.throws(()=>Q.cleanRecords([{...r,errors:-1}]));
  assert.equal(Q.cleanRecords([{...r,email:'not-retained'}])[0].email,undefined);
});
test('단계와 버전이 다르면 분리해서 집계한다',()=>{
  const r=Q.demo()[0];assert.equal(Q.summarize([r,{...r,id:'other',revision:2}]).length,2);
  assert.equal(Q.summarize([{...r,undos:3}])[0].undos,3);
});
