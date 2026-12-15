"""Optional standalone demo smoke test. No Numina server or fixture API needed.
Run: python docs/knowledge-atlas-v5/browser-smoke.py
Requires Python playwright plus installed Chromium (or CHROMIUM_PATH).
"""
from pathlib import Path
from playwright.async_api import async_playwright
import asyncio, json, os
here=Path(__file__).resolve().parent
demo_path=here/"knowledge-atlas-demo.html"
preview_dir=here/"screenshots"
preview_dir.mkdir(exist_ok=True)
async def verify_browser():
    report=[]
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or None,headless=True,args=["--no-sandbox"])
        for width,height in [(320,640),(375,812),(500,812),(768,420),(1024,768)]:
            page=await browser.new_page(viewport={"width":width,"height":height},device_scale_factor=1,reduced_motion="reduce")
            errors=[];page.on("pageerror",lambda err:errors.append(str(err)))
            await page.set_content(demo_path.read_text())
            await page.wait_for_selector('[data-action="node"]')
            # Check root and label geometry. Every visible chip must fit the viewport and avoid other chips.
            async def check(label):
                result=await page.evaluate("""() => {
                  const root=document.querySelector('#atlas').getBoundingClientRect();
                  const bs=[...document.querySelectorAll('#atlas .nka-chip')].map(x=>x.getBoundingClientRect());
                  const bad=bs.filter(r=>r.left<root.left-1||r.right>root.right+1||r.top<root.top-1||r.bottom>root.bottom+1).length;
                  let overlap=0;for(let i=0;i<bs.length;i++)for(let j=i+1;j<bs.length;j++){
                    const a=bs[i],b=bs[j];if(a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1)overlap++;
                  }
                  return {chips:bs.length,bad,overlap,headers:document.querySelectorAll('.demo-header h1').length,canvas:document.querySelectorAll('canvas').length,
                    scroll:document.documentElement.scrollHeight>innerHeight+1};
                }""")
                assert result["bad"]==0 and result["overlap"]==0 and result["headers"]==1 and result["canvas"]==0 and not result["scroll"],(width,height,label,result)
                return result
            await check("A")
            all_a=set()
            while True:
                all_a.update(await page.locator('[data-action="node"]').evaluate_all("(bs)=>bs.map(b=>b.dataset.id)"))
                nxt=page.locator('[data-action="next"]')
                if not await nxt.count() or await nxt.is_disabled():break
                await nxt.click();await check("A-page")
            assert len(all_a)==8
            await page.evaluate("location.hash='B/math'")
            await page.wait_for_function("document.querySelector('#page-title').textContent === '数学'")
            await check("B")
            all_b=set()
            while True:
                all_b.update(await page.locator('[data-action="node"]').evaluate_all("(bs)=>bs.map(b=>b.dataset.id)"))
                nxt=page.locator('[data-action="next"]')
                if not await nxt.count() or await nxt.is_disabled():break
                await nxt.click();await check("B-page")
            assert len(all_b)==12
            await page.evaluate("location.hash='C/math/fraction'")
            await page.wait_for_function("document.querySelector('#page-title').textContent === '分数'")
            await check("C")
            assert await page.locator('[data-id="stage-2"]').is_disabled()
            # Click the chip, not just the building center, to test real DOM hit testing.
            await page.locator('[data-id="stage-0"] .nka-chip').click()
            assert await page.locator('[data-id="stage-0"]').get_attribute("aria-pressed")=="true" or await page.locator('[data-id="stage-0"]').get_attribute("aria-current")=="true"
            await page.locator('[data-id="stage-1"] .nka-chip').click()
            await page.locator('[data-action="challenge"]').click()
            assert await page.locator('#challenge-dialog').is_visible()
            await page.locator('#complete-demo').click()
            assert not await page.locator('[data-id="stage-2"]').is_disabled()
            assert "2/3" in await page.locator(".nka-progress-count").inner_text()
            await page.evaluate("location.hash='C/math/ratio'")
            await page.wait_for_function("document.querySelector('#page-title').textContent === '比与比例'")
            assert await page.locator('[data-action="node"]').count()==1
            await check("C-single")
            # Return through B → A using the only app-level back button.
            await page.locator('#back').click()
            await page.wait_for_function("document.querySelector('#page-title').textContent === '数学'")
            await page.locator('#back').click()
            await page.wait_for_function("document.querySelector('#page-title').textContent === '我的知识宇宙'")
            assert await page.locator('#back').is_disabled()
            assert not errors,errors
            report.append({"viewport":f"{width}x{height}","subjects":len(all_a),"topics":len(all_b),"result":"PASS","pageErrors":errors})
            if width in [320,375,768,1024]:await page.screenshot(path=str(preview_dir/f"A-{width}x{height}.png"))
            await page.close()
        # Exercise reduced motion and art reuse, data injection, unmount/remount.
        page=await browser.new_page(viewport={"width":500,"height":812},reduced_motion="reduce")
        await page.set_content(demo_path.read_text());await page.wait_for_selector('.nka-node')
        result=await page.evaluate("""() => {
          const h=document.createElement('div');h.style.cssText='position:absolute;left:0;top:0;width:400px;height:500px';document.body.append(h);
          let clicked=0;
          const snap={key:'test',level:'A',title:'test',nodes:[{id:'x',label:'<img src=x onerror=alert(1)>',status:'available',progress:0.2}]};
          const controller=mountKnowledgeAtlas(h,snap,{activate:()=>clicked++,challenge:()=>{}});
          const art=h.querySelector('.nka-art svg');
          controller.update({...snap,nodes:[{...snap.nodes[0],progress:0.8,status:'complete'}]});
          const reused=art===h.querySelector('.nka-art svg');
          const safe=h.querySelectorAll('img').length===0&&h.textContent.includes('<img src=x onerror=alert(1)>');
          h.querySelector('button[data-action=node]').click();
          controller.destroy();
          const cleaned=h.childElementCount===0&&!h.classList.contains('nka-root');h.remove();
          return {reused,safe,clicked,cleaned,motion:getComputedStyle(document.querySelector('.nka-float')).animationName};
        }""")
        assert result=={"reused":True,"safe":True,"clicked":1,"cleaned":True,"motion":"none"},result
        report.append({"stateUpdateAndLifecycle":result,"result":"PASS"})
        await browser.close()
    return report

if __name__ == "__main__":
    print(json.dumps(asyncio.run(verify_browser()),ensure_ascii=False,indent=2))
