import {navigate} from './navigate.mjs';
export async function waitForGuide(page) {
  const diagnostic=message=>{if(message.type()==='error')console.error('브라우저 검사 · '+message.text());};
  page.on('console',diagnostic);
  try {
    await page.waitForFunction(()=>{
      const toast=document.querySelector('#toast');
      return toast?.textContent?.includes('선택한 버전과 저장된 검사 결과를 불러왔습니다.') ||
        (toast?.classList.contains('error-toast')&&!!toast.textContent);
    },{},{timeout:60000});
    const toast=page.locator('#toast');
    if(await toast.evaluate(el=>el.classList.contains('error-toast')))throw Error(await toast.innerText());
  } catch(error) {
    console.error('체험 화면 진단 · '+page.url()+'\n'+(await page.locator('body').innerText()).slice(0,4500));
    throw error;
  } finally {page.off('console',diagnostic);}
}
export async function skipGuide(page) {
  await page.locator('dialog[open] [data-action="guide-skip"]').click();
  await waitForGuide(page);
}
export async function openPreview(page){
  const dialog=page.locator('dialog[open]');
  if(await dialog.isVisible())await dialog.locator('[data-action="close-modal"]').first().click();
  await navigate(page,'home');
  await page.locator('[data-action="guided-experience"]').click();
  await skipGuide(page);
  await page.locator('.progress-text').waitFor({state:'hidden',timeout:60000});
  await page.getByRole('heading',{name:/^(변경 내용|전체 검사 결과)$/}).waitFor({timeout:60000});
  await navigate(page,'project');
  await page.getByText('Memora 버전 직접 체험',{exact:true}).click();
  const details=page.locator('.product-main details').filter({hasText:'Memora 버전 직접 체험'}).first();
  await details.locator('[data-action="preview-example"]').click();
  await page.locator('dialog[open] [data-preview-frame="0"]').waitFor();
}
