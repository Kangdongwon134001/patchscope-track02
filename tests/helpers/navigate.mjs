const owner={code:'overview',tests:'overview',visual:'overview',behavior:'overview',plan:'requests'};
export async function navigate(page,route){
  let actions=0;
  const click=async locator=>{actions++;await locator.click();};
  const menu=page.locator('.mobile-menu');
  const link=r=>page.locator('nav [data-action="navigate"][data-page="'+r+'"]').first();
  const open=async()=>{if(await menu.isVisible()&&await menu.getAttribute('aria-expanded')!=='true')await click(menu);};
  const close=async()=>{if(await menu.isVisible()&&await menu.getAttribute('aria-expanded')==='true')await click(page.locator('.sidebar-close'));};
  if(!await link(route).count()&&owner[route]){
    await open();await click(link(owner[route]));
  }
  if(await link(route).evaluate(e=>!!e.closest('.workspace-sidebar')))await open();else await close();
  await click(link(route));
  return actions;
}
export const routeLink=(page,route)=>({click:()=>navigate(page,route)});
