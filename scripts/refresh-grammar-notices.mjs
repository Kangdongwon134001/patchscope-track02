import {mkdir,writeFile} from 'node:fs/promises';
const repos={
  javascript:'tree-sitter/tree-sitter-javascript',typescript:'tree-sitter/tree-sitter-typescript',
  html:'tree-sitter/tree-sitter-html',css:'tree-sitter/tree-sitter-css',vue:'tree-sitter-grammars/tree-sitter-vue',
  python:'tree-sitter/tree-sitter-python',java:'tree-sitter/tree-sitter-java',c:'tree-sitter/tree-sitter-c',
  cpp:'tree-sitter/tree-sitter-cpp',c_sharp:'tree-sitter/tree-sitter-c-sharp'
};
const out='public/licenses/tree-sitter';await mkdir(out,{recursive:true});
for(const [name,repo] of Object.entries(repos)) {
  let body='',url='';
  for(const branch of ['master','main'])for(const filename of ['LICENSE','LICENSE.md']) {
    if(body)continue;const u='https://raw.githubusercontent.com/'+repo+'/'+branch+'/'+filename;
    const r=await fetch(u);if(r.ok){body=await r.text();url=u;}
  }
  if(!body)throw Error('라이선스 확인 실패 · '+repo);
  await writeFile(out+'/'+name+'-LICENSE',body);console.log(name+' · '+url);
}
