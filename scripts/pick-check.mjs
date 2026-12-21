import assert from 'node:assert/strict'
import {chromium} from '@playwright/test'
const browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})
try{
  const page=await browser.newPage({viewport:{width:360,height:820}})
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  const button=name=>page.getByRole('button',{name,exact:true})
  await page.goto('http://127.0.0.1:3100')
  await page.waitForSelector('.online')
  await button('Sign in').click()
  const modal=page.getByRole('dialog')
  await modal.getByText('New here?',{exact:false}).click()
  const name='Fan '+crypto.randomUUID().slice(0,6)
  await modal.getByLabel('Name',{exact:true}).fill(name)
  await modal.getByLabel('Email').fill(crypto.randomUUID()+'@example.invalid')
  await modal.getByLabel('Password').fill(crypto.randomUUID())
  await modal.getByRole('button',{name:'Create account',exact:true}).click()
  await modal.waitFor({state:'hidden'})
  for(let attempt=0;attempt<4;attempt++){
    const accepted=page.waitForResponse(r=>r.url().endsWith('/predictions')&&r.request().method()==='POST')
    await button('6-10').click()
    const response=await accepted
    if(response.status()===409)continue
    assert.equal(response.status(),201)
    const {prediction}=await response.json()
    console.log('Saved for match',prediction.cycle,'innings',prediction.innings,'over',prediction.over)
    await button('Leaderboard').click()
    await page.waitForFunction(()=>document.querySelector('.myPick')?.innerText.match(/runs|Voided/),null,{timeout:90000})
    if((await page.locator('.myPick').first().innerText()).includes('Voided')){
      await button('Close leaderboard').click()
      continue
    }
    await page.locator('.board tr.me').waitFor({timeout:10000})
    assert.equal(await page.locator('.board tr.me th').innerText(),name)
    assert.deepEqual(errors,[])
    console.log('PASS: live rank and points',await page.locator('.board tr.me').innerText())
    break
  }
  assert.equal(await page.locator('.board tr.me').count(),1)
}finally{await browser.close()}
