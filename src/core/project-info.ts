import type { SourceFile } from './contracts.ts';
export function projectInfo(files: SourceFile[]) {
  const languages: Record<string, number> = {};
  for (const f of files) {const ext=f.path.split('.').pop()?.toLowerCase()??'기타';languages[ext]=(languages[ext]??0)+1;}
  let dependencies:string[]=[], name='', version='';
  try {const p=JSON.parse(files.find(f=>f.path==='package.json')?.text??'{}');dependencies=Object.keys({...p.dependencies,...p.devDependencies});
    name=typeof p.name==='string'?p.name:'';version=typeof p.version==='string'?p.version:'';} catch { /* syntax reported by analysis */ }
  return {languages:Object.entries(languages).sort((a,b)=>b[1]-a[1]),
    entries:files.filter(f=>/(^|\/)(index\.html|main\.[jt]sx?|app\.[jt]sx?|package\.json)$/i.test(f.path)).map(f=>f.path),dependencies,
    name,version,unreadable:files.filter(f=>f.text===undefined).length};
}
