const tasks = [{id:1,text:'회의 자료 정리',done:false},{id:2,text:'메일 확인',done:true}];
function render() {
  const list=document.querySelector('#tasks'); list.replaceChildren();
  for (const item of tasks) {
    const li=document.createElement('li'), box=document.createElement('input'), label=document.createElement('label');
    box.type='checkbox'; box.checked=item.done; box.setAttribute('aria-label',item.text+' 완료');
    box.addEventListener('change',()=>{item.done=box.checked;render();});
    label.textContent=item.text; li.append(box,label); list.append(li);
  }
  document.querySelector('#count').textContent='남은 일 '+tasks.filter(t=>!t.done).length+'개 · 전체 '+tasks.length+'개';
}
document.querySelector('#form').addEventListener('submit',e=>{
  e.preventDefault(); const input=document.querySelector('#task'), text=input.value.trim();
  if (!text) return; tasks.push({id:Date.now(),text,done:false}); input.value=''; render();
});
function clearCompleted() {for(let i=tasks.length-1;i>=0;i--) if(tasks[i].done) tasks.splice(i,1); render();}
document.querySelector('#clear').addEventListener('click',clearCompleted);
render();
