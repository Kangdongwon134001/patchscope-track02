function calculate(a,op,b) {
  switch(op) {
    case '+': return a+b;
    case '-': return a-b;
    case '*': return a*b;
    case '/': if (b===0) throw Error('0으로 나눌 수 없습니다.'); return a/b;
    default: throw Error('지원하지 않는 연산입니다.');
  }
}
document.querySelector('#calc').addEventListener('submit',e=>{
  e.preventDefault(); const value=id=>document.querySelector(id).value;
  try {document.querySelector('#result').textContent='결과 '+calculate(Number(value('#a')),value('#op'),Number(value('#b')));}
  catch(error) {document.querySelector('#result').textContent=error.message;}
});
