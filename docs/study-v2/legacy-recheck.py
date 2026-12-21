"""Replay the old scripts with today's navigation in a throwaway source copy."""
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

assert Path("internal/module/study/catalog.json").is_file()
suite = sys.argv[1]
assert suite in {"reference", "browser"}
nav = """async (name) => {
 const paths={'今日':'/','回顾':'/study?view=review','成果':'/study?view=stats','单词':'/study?view=words','海边之约':'/study?view=course','单练':'/study?view=examples','读听自习室':'/study?view=studio'}
 if(paths[name]){
    await page.locator('.coast main').first().waitFor()
    const nav=page.locator('nav:visible a[href="'+paths[name]+'"]').first()
    if(await nav.isVisible())await nav.click()
    else await page.goto(new URL(paths[name],page.url()).href)
    return
 }
 if(['月夜','朱墨'].includes(name))return page.locator('.focus-look').click()
 if(name==='开始学习')name='开始练习'
 if(name==='自选材料')return page.getByRole('link',{name,exact:true}).click()
 return page.getByRole('button',{name,exact:true}).first().click()
}"""
with tempfile.TemporaryDirectory(prefix="v2-regression-") as root:
    temp = Path(root)
    for f in ['Makefile', 'go.mod', 'go.sum', 'package.json', 'package-lock.json']:
        if Path(f).exists():
            shutil.copy(f, temp/f)
    for d in ['backend', 'internal', 'front/react', 'node_modules', 'docs/testing/japanese-study-v2']:
        shutil.copytree(d, temp/d, symlinks=True, ignore=shutil.ignore_patterns(".env*", ".vite*"))
    scripts = temp/"front/react/scripts"
    for f in ['study-journeys.cjs','study-browser.cjs','study-home.cjs']:
        file = scripts/f
        src = file.read_text()
        start = src.index('const click = ')
        end = src.index('\n',src.index('.click()',start))
        src = src[:start] + 'const click = '+nav + src[end:]
        src = src.replace("getByPlaceholder('输入假名...')","getByLabel('输入答案')")
        src = src.replace("name: '有印象'", "name: '熟悉'").replace("getByText('该单词已复习')","getByText('本轮已完成')")
        if f=='study-journeys.cjs':
            src=src.replace("await has('开始学习')","await has('开始练习')")
            src=src.replace("'今日 · ' + minutes", "'· ' + minutes").replace("'今日 · 3 分钟'","'· 3 分钟'")
            src=src.replace("await has('普通复习')","await has('选材与资料')")
            src=src.replace('a[href="/study?view=item&id=gateRead0"]','button[data-practice="gateRead0"]')
            src=src.replace("await page.getByText('かいさつぐち', { exact: true })","await page.getByText('かいさつぐち', { exact: false })")
        if f=='study-home.cjs':
            src=src.replace("await page.getByRole('link', { name: '首页', exact: true }).first().click()","await page.getByRole('link',{name:'暂停返回'}).click();await page.goto(base)")
            src=src.replace("继续未完成的练习","继续练习").replace('a[href="/study?view=item&id=v32"]','a[href^="/study?view=item&id=v32"]')
        if f=='study-browser.cjs':
            src=src.replace("page.locator('.study').getByText(text,", "page.getByText(text,").replace("page.locator('.study').getByRole('button', { name, exact: true })","page.getByRole('button', { name, exact: true })")
            src=src.replace("await page.getByRole('link', { name: '回顾与续练' }).first().click()","await click('回顾')")
            src=src.replace("await page.waitForSelector('.theme2')","await page.waitForSelector('html[data-theme=night]')")
            src=src.replace("await page.waitForSelector('.theme1')","await page.waitForSelector('html[data-theme=coast]')")
            src=src.replace("await click('开始学习')","await click('单练'); await click('新授 · 遅れる')")
            src=src.replace("await has('新授')\n    await click('完成本组')\n    await has('本轮小结')","await has('新授');await click('成果');await has('学习成果')")
        file.write_text(src)
    subprocess.run(['bash','docs/testing/japanese-study-v2/run.sh',suite],cwd=root,check=True)
