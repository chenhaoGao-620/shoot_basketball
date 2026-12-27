module.exports=async function chooseTarget(p,area='full',time=0){
 await p.waitForSelector('#regionSeek:enabled');
 if(time>0){
   await p.locator('#regionSeek').evaluate((el,t)=>{el.value=t;el.dispatchEvent(new Event('input'))},time);
   await p.waitForFunction(()=>parseFloat(document.querySelector('#regionTime').textContent)>.3);
 }
 await p.selectOption('#region',area);
 await p.click('#identify');
 await p.waitForFunction(()=>!document.querySelector('#start').disabled||document.querySelector('#targetNote').dataset.kind==='warn');
 if(await p.isDisabled('#start'))throw Error(await p.innerText('#targetNote'));
 await p.click('#start');
};
