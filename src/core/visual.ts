import pixelmatch from 'pixelmatch';
import type { VisualPair, UiElement } from './contracts.ts';
export function compareElements(before:UiElement[],after:UiElement[]) {
  const a=new Map(before.map(x=>[x.key,x])),b=new Map(after.map(x=>[x.key,x]));
  return {
    added:after.filter(x=>!a.has(x.key)),
    removed:before.filter(x=>!b.has(x.key)),
    moved:after.flatMap(x=>{
      const old=a.get(x.key);
      return old && (['x','y','width','height'] as const).some(k=>Math.abs(old[k]-x[k])>3)?[{before:old,after:x}]:[];
    }),
  };
}
export type VisualResult = {width: number; height: number; changed: number; percent: number; diff: string; dimensionsChanged: boolean};
export function imageFrom(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image(); img.onload = () => resolve(img); img.onerror = () => reject(Error('이미지를 읽지 못했습니다.')); img.src = src;
  });
}
export async function readImage(file: File): Promise<string> {
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) throw Error('8 MiB 이하의 PNG, JPEG, WebP 파일을 선택하세요.');
  return new Promise((resolve, reject) => {
    const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(Error('파일을 읽지 못했습니다.')); r.readAsDataURL(file);
  });
}
export async function compareVisual(pair: Pick<VisualPair, 'before' | 'after'>, threshold = 0.1): Promise<VisualResult> {
  const [a,b] = await Promise.all([imageFrom(pair.before), imageFrom(pair.after)]);
  const width = Math.max(a.naturalWidth,b.naturalWidth), height = Math.max(a.naturalHeight,b.naturalHeight);
  if (!width || !height || width * height > 8_500_000) throw Error('비교 이미지는 850만 픽셀 이하여야 합니다.');
  const canvas = () => {const c = document.createElement('canvas'); c.width=width; c.height=height; return c;};
  const x=canvas(), y=canvas(), z=canvas();
  const cx=x.getContext('2d', {willReadFrequently:true})!, cy=y.getContext('2d', {willReadFrequently:true})!, cz=z.getContext('2d')!;
  cx.fillStyle=cy.fillStyle='#fff'; cx.fillRect(0,0,width,height); cy.fillRect(0,0,width,height);
  cx.drawImage(a,0,0); cy.drawImage(b,0,0);
  const pa=cx.getImageData(0,0,width,height), pb=cy.getImageData(0,0,width,height), out=cz.createImageData(width,height);
  const changed=pixelmatch(pa.data,pb.data,out.data,width,height,{threshold: Math.max(0,Math.min(1,threshold))});
  cz.putImageData(out,0,0);
  return {width,height,changed,percent:changed/(width*height)*100,diff:z.toDataURL('image/png'),
    dimensionsChanged:a.naturalWidth !== b.naturalWidth || a.naturalHeight !== b.naturalHeight};
}
