export async function navigate(page,route,{advanced=route==='plan'}={}){
  let actions=0;
  const click=async locator=>{actions++;await locator.click();};
  await page.locator('dialog[open]').waitFor({state:'hidden',timeout:60000});
  await page.locator('.analysis-progress').waitFor({state:'hidden',timeout:60000});
  if(route==='home'){await click(page.locator('[data-action="go-home"]').first());return actions;}
  const menu=page.locator('.mobile-menu');
  const link=page.locator('.workspace-sidebar [data-action="navigate"][data-page="'+route+'"]').first();
  if(await menu.isVisible()&&await menu.getAttribute('aria-expanded')!=='true')await click(menu);
  if(await link.count()){
    const details=link.locator('xpath=ancestor::details');
    for(let attempt=0;attempt<3;attempt++){
      if(await details.count()&&!(await details.first().evaluate(e=>e.open)))await click(details.first().locator('summary'));
      try{actions++;await link.click({timeout:3000});break;}
      catch(error){if(attempt===2)throw error;}
    }
  }else{
    const url=new URL(page.url());url.hash=route;await page.goto(url.href);actions++;
  }
  if(route==='plan'&&advanced&&await page.locator('[data-action="advanced-plan"]').isVisible())await click(page.locator('[data-action="advanced-plan"]'));
  return actions;
}
export const routeLink=(page,route)=>({click:()=>navigate(page,route,{advanced:route==='plan'})});
