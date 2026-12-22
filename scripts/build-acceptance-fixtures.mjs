import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';

// Independent, small applications. Oracle expectations live in tests/acceptance-oracle.json.
const apps=[
  {id:'water-delivery',title:'생수 배송 관리',lang:'js',functions:[
    ['cancelDelivery','배송 취소',['queued'],'return Math.max(0, queued - 1);','return queued;'],
    ['remainingDeliveries','남은 배송 계산',['queued','done'],'return Math.max(0, queued - done);'],
    ['deliveryFee','배송비 계산',['bottles'],'return bottles * 500;']]},
  {id:'class-schedule',title:'강의 시간표',lang:'js',functions:[
    ['removeClass','강의 삭제',['count'],'return Math.max(0, count - 1);','return count;'],
    ['countClasses','강의 수 계산',['morning','afternoon'],'return morning + afternoon;'],
    ['totalCredits','학점 계산',['classes'],'return classes * 3;']]},
  {id:'seat-reservation',title:'항공기 좌석 예약',lang:'js',functions:[
    ['cancelSeat','좌석 예약 취소',['reserved'],'return Math.max(0, reserved - 1);','return reserved;'],
    ['reserveSeat','좌석 예약',['reserved'],'return Math.min(180, reserved + 1);'],
    ['availableSeats','잔여 좌석 계산',['reserved'],'return Math.max(0, 180 - reserved);']]},
  {id:'library-loan',title:'도서 대여 관리',lang:'js',functions:[
    ['returnBook','도서 반납',['borrowed'],'return Math.max(0, borrowed - 1);','return borrowed;'],
    ['borrowBook','도서 대여',['borrowed'],'return borrowed + 1;'],
    ['lateFee','연체료 계산',['days'],'return days * 100;']]},
  {id:'sales-settlement',title:'매출 정산',lang:'py',functions:[
    ['refund_amount','환불 후 금액',['total','refund'],'return max(0, total - refund)','return total + refund'],
    ['net_sales','순매출 계산',['gross','refund'],'return gross - refund'],
    ['tax_amount','세액 계산',['gross'],'return gross // 10']]},
  {id:'student-grades',title:'학생 성적 관리',lang:'java',className:'Grades',functions:[
    ['averageScore','평균 점수',['total','count'],'return count == 0 ? 0 : total / count;','return total / (count + 1);'],
    ['isPassing','통과 여부',['score'],'return score >= 60 ? 1 : 0;'],
    ['gradeRank','등급 계산',['score'],'return score >= 90 ? 3 : score >= 75 ? 2 : 1;']]},
  {id:'inventory',title:'재고 관리',lang:'c',functions:[
    ['removeStock','재고 출고',['stock','amount'],'return stock > amount ? stock - amount : 0;','return stock + amount;'],
    ['stockValue','재고 금액',['stock','price'],'return stock * price;'],
    ['lowStock','부족 재고 확인',['stock'],'return stock < 5 ? 1 : 0;']]},
  {id:'image-labels',title:'이미지 분류 목록',lang:'js',functions:[
    ['removeLabel','분류 항목 삭제',['count'],'return Math.max(0, count - 1);','return count;'],
    ['addLabel','분류 항목 추가',['count'],'return count + 1;'],
    ['pendingReview','검토 대기 계산',['total','reviewed'],'return Math.max(0, total - reviewed);']]},
];
const root=path.resolve('tests/acceptance-projects');
for(const app of apps)for(const version of ['A','B','C1','C2']) {
  const dir=path.join(root,app.id,version);await mkdir(dir,{recursive:true});
  const funcs=app.functions.filter((_,i)=>i<2||version==='B'||version==='C2');
  const body=([name,,args,ok,broken])=>({name,args,code:version==='B'&&broken?broken:ok});
  const parts=funcs.map(body);
  let source='',file='';
  if(app.lang==='js') {
    file='app.js';source=parts.map(f=>'function '+f.name+'('+f.args.join(', ')+') { '+f.code+' }').join('\n')+
      '\nif (typeof document !== "undefined") {\n  const form = document.querySelector("#calculator");\n  form.addEventListener("submit", event => {\n    event.preventDefault();\n    const values = new FormData(form);\n    const action = values.get("action");\n    const args = values.getAll("number").map(Number);\n    const handlers = {'+parts.map(f=>f.name+': '+f.name).join(', ')+'};\n    document.querySelector("#result").textContent = String(handlers[action](...args));\n  });\n}\n';
    const html='<!doctype html>\n<html lang="ko"><meta charset="utf-8"><title>'+app.title+'</title><body><h1>'+app.title+'</h1>'+
      '<form id="calculator"><label>작업 <select name="action">'+funcs.map(([n,label])=>'<option value="'+n+'">'+label+'</option>').join('')+
      '</select></label> <label>수량 <input type="number" name="number" min="0" value="4" required></label> '+
      '<label>추가 수량 <input type="number" name="number" min="0" value="2" required></label> <button>계산</button></form><output id="result" aria-live="polite"></output>'+
      '<script src="app.js"></script></body></html>\n';await writeFile(path.join(dir,'index.html'),html);
  } else if(app.lang==='py') {
    file='sales.py';source=parts.map(f=>'def '+f.name+'('+f.args.join(', ')+'):\n    '+f.code+'\n').join('\n');
    source+='\nif __name__ == "__main__":\n    import sys\n    print(globals()[sys.argv[1]](*map(int, sys.argv[2:])))\n';
  } else if(app.lang==='java') {
    file=app.className+'.java';source='public class '+app.className+' {\n'+parts.map(f=>'  public static int '+f.name+'('+f.args.map(a=>'int '+a).join(', ')+') { '+f.code+' }').join('\n')+
      '\n  public static void main(String[] args) throws Exception {\n    Class<?>[] types = new Class<?>[args.length - 1];\n    Object[] values = new Object[args.length - 1];\n    for (int i = 1; i < args.length; i++) { types[i-1] = int.class; values[i-1] = Integer.parseInt(args[i]); }\n    try { System.out.print('+app.className+'.class.getMethod(args[0], types).invoke(null, values)); }\n    catch (NoSuchMethodException e) { System.out.print("null"); }\n  }\n}\n';
  } else {
    file='inventory.c';source='#include <stdio.h>\n#include <stdlib.h>\n#include <string.h>\n'+parts.map(f=>'int '+f.name+'('+f.args.map(a=>'int '+a).join(', ')+') { '+f.code+' }').join('\n')+
      '\nint main(int argc, char **argv) {\n  if (argc < 3) return 1;\n'+parts.map(f=>'  if (!strcmp(argv[1], "'+f.name+'") && argc == '+(f.args.length+2)+') { printf("%d", '+f.name+'('+f.args.map((_,i)=>'atoi(argv['+(i+2)+'])').join(', ')+')); return 0; }').join('\n')+
      '\n  printf("null"); return 0;\n}\n';
  }
  await writeFile(path.join(dir,file),source);
  await writeFile(path.join(dir,'README.md'),'# '+app.title+'\n\n검증 버전 '+version+' · '+app.lang+'\n');
}
console.log('독립 프로그램 '+apps.length+'개, 버전 '+(apps.length*4)+'개를 작성했습니다.');
