const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const { trainingOverview, upcoming } = require('../../miniprogram/utils/homePresenter')
const time = require('../../miniprogram/utils/time')
const root = path.resolve(__dirname, '../../miniprogram')
const active = { session_id:'active', source_type:'from_plan', status:'in_progress', title:'进行中卧推', done_sets:1, exercises:[{name:'卧推',sets:[{},{}]}] }
function setup(role = 'student', overrides = {}) {
  let page
  const calls = []
  const app = { globalData: { role, session:{user:{userId:'u1',displayName:'测试',coachProfile:role === 'coach' ? {coachId:'c1'} : null},grantedRoles:role === 'coach' ? ['student','coach'] : ['student']} }, persist(){}, toast(){} }
  const training = {
    listPlansForStudent: async () => { calls.push('plans'); return {data:[]} },
    listSessions: async () => { calls.push('sessions'); return {data:[active]} }, ...overrides.training
  }
  const binding = {
    refreshMe: async () => ({grantedRoles:app.globalData.session.grantedRoles}),
    getActivePrimaryCoach: () => ({coachName:'林野',coachId:'c1'}),
    listBoundStudentsForCoachAsync: async () => { calls.push('students'); return [{name:'学员甲',studentId:'s1'}] }, ...overrides.binding
  }
  const booking = { listBookings: async (app, query) => { calls.push(query.dateKey ? 'today-bookings':'bookings'); return {data:[]} }, statusLabel:value => value, ...overrides.booking }
  const growth = { getSummary:async () => {calls.push('growth');return {data:{sessionCount:2,trainingDays:2,planCompletionRate:50,empty:{volume:false},volumeKg:400}}}, ...overrides.growth }
  const quotes = require('../../miniprogram/utils/quotes')
  const dialog = { alert(){return Promise.resolve({confirm:true})}, confirm(){return Promise.resolve({confirm:true})}, prompt(){return Promise.resolve({confirm:true,content:''})}, actionSheet(){return Promise.resolve({tapIndex:0})} }
  const dependencies = {'../../utils/role':{syncRoleBar(p){p.setData({role:app.globalData.role,canSwitchCoach:app.globalData.role==='coach'})},goProfile(){}},'../../utils/guard':{requireLogin:()=>true},'../../utils/permission':{canActivateRole:()=>role==='coach'},'../../utils/time':time,'../../utils/homePresenter':{trainingOverview,upcoming},'../../utils/quotes':quotes,'../../services/bindingApi':binding,'../../services/bookingApi':booking,'../../services/growthApi':growth,'../../services/trainingApi':training,'../../utils/interaction':{reducedMotion(){return false}},'../../utils/dialog':dialog}
  vm.runInNewContext(fs.readFileSync(path.join(root,'pages/home/index.js'),'utf8'),{Page:p=>{page=p},getApp:()=>app,wx:{},require:id=>{if(!(id in dependencies))throw Error(id);return dependencies[id]}})
  page.setData = function(values){Object.assign(this.data,values)}
  return {page,app,calls}
}
test('homepage only describes a plan as today when its published date matches; active workout takes priority',()=>{
  const plans = [{plan_id:'p1',published:{title:'未来计划',planned_date:'2026-12-01',exercises:[]}}]
  assert.equal(trainingOverview(null,plans,'2026-10-28',[]).todayPlan,null)
  const view = trainingOverview(active,plans,'2026-10-28',[])
  assert.equal(view.trainingTitle,'进行中卧推');assert.equal(view.progressPercent,50);assert.equal(view.trainingAction,'继续训练')
})
test('homepage marks today plan complete and routes CTA to growth copy',()=>{
  const plans = [{plan_id:'p-today',published:{title:'今日下肢',planned_date:'2026-10-28',exercises:[{name:'深蹲',sets:[{},{}]}]}}]
  const sessions = [{plan_id:'p-today',status:'completed',business_date:'2026-10-28',source_type:'from_plan',done_sets:2}]
  const view = trainingOverview(null,plans,'2026-10-28',sessions)
  assert.equal(view.todayPlanDone,true)
  assert.equal(view.trainingAction,'今日已完成')
  assert.equal(view.progressPercent,100)
})
test('homepage upcoming course excludes expired and cancelled rows',()=>{
  const now=Date.now(), next={status:'pending',startAt:now+60000}
  assert.equal(upcoming([{status:'confirmed',startAt:now-1},{status:'cancelled',startAt:now+1},next],now),next)
})
test('student homepage presents live session and statistics without querying coach-only students',async()=>{
  const {page,calls}=setup();await page.refreshPage()
  assert.equal(page.data.trainingTitle,'进行中卧推');assert.equal(page.data.weekCount,2);assert.equal(page.data.planRateText,'50%')
  assert.equal(page.data.loading,false);assert.equal(calls.includes('students'),false)
  assert.ok(page.data.dailyQuote && page.data.dailyQuote.cn && page.data.dailyQuote.en)
  const homeXml=fs.readFileSync(path.join(root,'pages/home/index.wxml'),'utf8')
  const greetAt=homeXml.indexOf('class="home-greet"')
  const quoteAt=homeXml.indexOf('class="home-quote"')
  const weekAt=homeXml.indexOf('本周训练')
  assert.ok(greetAt>=0 && quoteAt>greetAt && quoteAt<weekAt)
  assert.equal(homeXml.includes('quote-card'),false)
  assert.equal(homeXml.includes('quote-en'),false)
  const dateAt=homeXml.indexOf('home-date')
  assert.ok(dateAt>greetAt && dateAt<quoteAt)
  const css=fs.readFileSync(path.join(root,'pages/home/index.wxss'),'utf8')
  const quoteBlock=css.slice(css.indexOf('.home-quote'),css.indexOf('.companion-card'))
  assert.doesNotMatch(quoteBlock,/border:|background:|border-radius:/)
})
test('daily quote stays the same on the same Shanghai day and rotates across dates',()=>{
  const quotes=require('../../miniprogram/utils/quotes')
  const a=quotes.pickDailyQuote('2026-11-07')
  assert.equal(a.cn,quotes.pickDailyQuote('2026-11-07').cn)
  assert.ok(a.cn && a.en)
  assert.equal(quotes.QUOTES.length,6)
  const seen=new Set(quotes.QUOTES.map((_,i)=>quotes.pickDailyQuote('2026-01-'+String(i+1).padStart(2,'0')).cn))
  assert.ok(seen.size>=2)
})
test('coach homepage uses its own profile and actual day courses, without querying learner training',async()=>{
  const {page,calls}=setup('coach',{booking:{listBookings:async(app,query)=>({data:query.dateKey ? [{booking_id:'b1',status:'confirmed',startAt:2},{booking_id:'b2',status:'cancelled',startAt:1}] : [{status:'pending'}]})}})
  await page.refreshPage();assert.equal(page.data.todayCourseCount,1);assert.equal(page.data.pendingCoachCount,1);assert.equal(page.data.boundCount,1)
  assert.equal(calls.includes('plans'),false);assert.equal(calls.includes('growth'),false)
})
test('coach homepage summarizes follow-up, inactive and new students and previews the first three',async()=>{
  const today=time.todayKey()
  const old=time.addDays(today,-10)
  const students=[
    {studentId:'a',name:'张伟',boundAt:time.shanghaiLocalToMs('2025-11-01','12:00')},
    {studentId:'b',name:'李娜',boundAt:time.shanghaiLocalToMs('2025-11-01','12:00')},
    {studentId:'c',name:'王芳',boundAt:time.shanghaiLocalToMs('2025-11-01','12:00')},
    {studentId:'d',name:'新人',boundAt:time.shanghaiLocalToMs(today,'12:00')}
  ]
  const sessions={
    a:[{session_id:'a1',student_id:'a',source_type:'from_plan',status:'completed',business_date:today}],
    b:[{session_id:'b1',student_id:'b',source_type:'from_plan',status:'completed',business_date:time.addDays(today,-2),coach_reviewed_at:1}],
    c:[{session_id:'c1',student_id:'c',source_type:'from_plan',status:'completed',business_date:old}],
    d:[]
  }
  const {page}=setup('coach',{
    binding:{listBoundStudentsForCoachAsync:async()=>students},
    training:{listSessions:async(app,query)=>({data:sessions[query.studentId]||[]})},
    booking:{listBookings:async(app,query)=>({data:query.dateKey?[{booking_id:'class',student_id:'a',status:'completed',startAt:1}]:[]})}
  })
  await page.refreshPage()
  assert.equal(page.data.followupCount,1)
  assert.equal(page.data.inactiveCount,1)
  assert.equal(page.data.newStudentCount,1)
  assert.equal(page.data.studentCards.length,3)
  assert.equal(page.data.studentCards.map((row)=>row.name).join(','),'张伟,李娜,王芳')
  assert.equal(page.data.studentCards[0].tag,'待点评')
  assert.equal(page.data.studentCards.some((row)=>row.name==='新人'),false)
  const home=fs.readFileSync(path.join(root,'pages/home/index.wxml'),'utf8')
  assert.ok(home.includes('学员状态概览'))
  assert.ok(home.includes('快捷入口'))
  assert.ok(home.includes('本月新增学员'))
  assert.equal(home.includes('辅助工具'),false)
})
test('coach students page fills the width and overlays the wheel without squeezing layout',()=>{
  const wxml=fs.readFileSync(path.join(root,'pages/students/index.wxml'),'utf8')
  const wxss=fs.readFileSync(path.join(root,'pages/students/index.wxss'),'utf8')
  assert.equal(wxml.includes('is-wheel'),false)
  assert.equal(wxml.includes('wheel-frost'),false)
  assert.ok(wxml.includes('wheel-layer'))
  assert.ok(wxml.includes('bindtap="onToggleWheel"'))
  assert.equal(/\.students-page\s*\{[^}]*padding-right/.test(wxss),false)
  assert.equal(wxss.includes('padding-right: 280rpx'),false)
  assert.equal(wxss.includes('.wheel-frost'),false)
  assert.ok(wxss.includes('.wheel-layer'))
  assert.ok(wxss.includes('backdrop-filter'))
  assert.ok(wxss.includes('.wheel-layer.is-open'))
  assert.ok(wxss.includes('transition: transform'))
})
test('failed homepage API is visible and does not invent training content',async()=>{
  const {page}=setup('student',{training:{listPlansForStudent:async()=>{throw Error('网络不可用')}}})
  await page.refreshPage();assert.equal(page.data.trainingError,'网络不可用');assert.equal(page.data.activeSession,null);assert.equal(page.data.loading,false)
})
test('stale homepage response cannot overwrite a different account',async()=>{
  let resolve
  const {page,app}=setup('student',{training:{listSessions:()=>new Promise(r=>{resolve=r})}})
  const old=page.refreshPage();app.globalData.session.user.userId='u2';page.setData({trainingTitle:'另一账号'})
  resolve({data:[active]});await old;assert.equal(page.data.trainingTitle,'另一账号')
})
test('student homepage start-training shortcut goes to the workout record tab',()=>{
  const wxml=fs.readFileSync(path.join(root,'pages/home/index.wxml'),'utf8')
  const match=wxml.match(/<button class="quick-card card-press" bindtap="(\w+)">[\s\S]*?<view class="card-title">开始训练<\/view>/)
  assert.ok(match)
  assert.equal(match[1],'goWorkout')
})
test('all routed native pages register their custom components and bound handlers',()=>{
  const app=JSON.parse(fs.readFileSync(path.join(root,'app.json'),'utf8'))
  const nativeHyphen=new Set(['scroll-view','swiper-item','picker-view','picker-view-column','radio-group','checkbox-group','rich-text','web-view','cover-view','cover-image','camera','live-player','live-pusher','page-container','root-portal','movable-area','movable-view','match-media','navigation-bar','page-meta'])
  for(const route of app.pages){
    const sourceFile=path.join(root,route+'.js'),wxml=fs.readFileSync(path.join(root,route+'.wxml'),'utf8'),config=JSON.parse(fs.readFileSync(path.join(root,route+'.json'),'utf8'))
    let definition
    vm.runInNewContext(fs.readFileSync(sourceFile,'utf8'),{require:createRequire(sourceFile),Page:p=>{definition=p},wx:{},getApp:()=>({globalData:{}}),console})
    for(const match of wxml.matchAll(/\b(?:bind|catch)(?::?[a-zA-Z]+)="([a-zA-Z_]\w*)"/g))assert.equal(typeof definition[match[1]],'function',route+': missing event '+match[1])
    for(const match of wxml.matchAll(/<([a-z][\w]*-[\w-]+)/g))if(!nativeHyphen.has(match[1]))assert.ok((config.usingComponents||{})[match[1]]||(app.usingComponents||{})[match[1]],route+': unregistered '+match[1])
  }
})
test('diary accordion exposes each record section through its toggle handler',()=>{
  const wxml=fs.readFileSync(path.join(root,'pages/diary/index.wxml'),'utf8')
  let page
  const source=path.join(root,'pages/diary/index.js')
  vm.runInNewContext(fs.readFileSync(source,'utf8'),{Page:p=>{page=p},require:createRequire(source),wx:{},getApp:()=>({})})
  page.setData=function(values){Object.assign(this.data,values)}
  assert.ok(wxml.includes('bindtap="onTogglePanel"'))
  const sections=page.buildAccordion({meals:[],sessions:[],coachNotes:[],shares:{}})
  page.setData({openPanel:''})
  for(const section of sections){page.onTogglePanel({currentTarget:{dataset:{id:section.id}}});assert.equal(page.data.openPanel,section.id);page.onTogglePanel({currentTarget:{dataset:{id:section.id}}});assert.equal(page.data.openPanel,'')}
  assert.ok(sections.some(x=>x.id==='training'))
})
test('diary meals offer handwritten and photo logging with source labels',()=>{
  const wxml=fs.readFileSync(path.join(root,'pages/diary/index.wxml'),'utf8')
  assert.ok(wxml.includes('拍照记饮食'))
  assert.ok(wxml.includes('手写添加'))
  assert.ok(wxml.includes('手写描述这一餐'))
  assert.ok(wxml.includes('bindtap="goFoodPhoto"'))
  const urls=[]
  let page
  const source=path.join(root,'pages/diary/index.js')
  vm.runInNewContext(fs.readFileSync(source,'utf8'),{Page:p=>{page=p},require:createRequire(source),wx:{navigateTo:x=>urls.push(x.url)},getApp:()=>({})})
  page.data=JSON.parse(JSON.stringify(page.data))
  page.setData=function(values){Object.assign(this.data,values)}
  page.setData({localDate:'2026-11-07'})
  const photo=page.presentMeal({mealType:'lunch',foodText:'鸡胸',macrosG:{carbs:12,protein:35,fat:8},isEstimate:true,sourceTaskId:'task1'})
  assert.equal(photo.sourceLabel,'拍照估算')
  assert.equal(photo.showMacros,true)
  assert.equal(photo.macrosViews[1].value,'35')
  const unknown=page.presentMeal({mealType:'dinner',sourceTaskId:'task2',isEstimate:true,macrosG:{carbs:null,protein:null,fat:null}})
  assert.equal(unknown.sourceLabel,'拍照估算')
  assert.equal(unknown.showMacros,true)
  assert.equal(unknown.macrosViews[0].value,'—')
  const hand=page.presentMeal({mealType:'snack',foodText:'苹果'})
  assert.equal(hand.sourceLabel,'手写')
  assert.equal(hand.showMacros,false)
  page.goFoodPhoto()
  assert.equal(urls[0],'/pages/food-photo/index?date=2026-11-07')
  const mealHint=page.buildAccordion({meals:[],sessions:[],coachNotes:[],shares:{}}).find(x=>x.id==='meal').hint
  assert.equal(mealHint,'手写或拍照添加')
})
test('food photo keeps the diary date and can return to handwritten logging',()=>{
  const wxml=fs.readFileSync(path.join(root,'pages/food-photo/index.wxml'),'utf8')
  assert.ok(wxml.includes('改用手写记下这一餐'))
  let page
  const source=path.join(root,'pages/food-photo/index.js')
  const urls=[]
  let stack=[{route:'pages/diary/index'},{route:'pages/food-photo/index'}]
  vm.runInNewContext(fs.readFileSync(source,'utf8'),{Page:p=>{page=p},require:createRequire(source),wx:{navigateTo:x=>urls.push(x.url),navigateBack:()=>urls.push('back')},getApp:()=>({globalData:{session:{user:{userId:'u1'}},pendingFoodPhoto:null}}),getCurrentPages:()=>stack,console})
  page.data=JSON.parse(JSON.stringify(page.data))
  page.setData=function(values){Object.assign(this.data,values)}
  page.onLoad({date:'2026-11-07'})
  assert.equal(page.data.localDate,'2026-11-07')
  page.goDiary()
  assert.equal(urls[0],'back')
  stack=[{route:'pages/food-photo/index'}]
  page.goDiary()
  assert.equal(urls[1],'/pages/diary/index?date=2026-11-07')
})
test('coach record composer keeps typed comments while voice handlers exist',()=>{
  let page
  const source=path.join(root,'pages/record/index.js')
  const wxStub={getSetting(opts){opts&&opts.fail&&opts.fail()},authorize(){},getRecorderManager(){return {start(){},stop(){},onStop(){},onError(){}}},getFileSystemManager(){return {readFile(){}}}}
  vm.runInNewContext(fs.readFileSync(source,'utf8'),{Page:p=>{page=p},require:createRequire(source),wx:wxStub,getApp:()=>({globalData:{},toast(){}})})
  page.setData=function(values){Object.assign(this.data,values)}
  page.onLoad()
  page.setData({publicNote:'注意肩胛',session:{status:'completed'},voiceBusy:false,syncing:false})
  assert.equal(page.data.publicNote,'注意肩胛')
  assert.equal(typeof page.onNoteVoiceToggle,'function')
  page.onPublicNote({detail:{value:'注意肩胛，下次先降重量'}})
  assert.equal(page.data.publicNote,'注意肩胛，下次先降重量')
})
test('coach review serializes corrections and publishes the saved session',async()=>{
  let page, writes=0, reviews=0
  const initial={session_id:'c-session',revision:1,shared_at:1,coach_id:'coach',exercises:[{sets:[{id:'a',state:'done'},{id:'b',state:'done'}]}]}
  const api={
    async updateActualSet(){writes++;return {data:{...initial,revision:1+writes}}},
    async publishCoachReview(){reviews++;return {data:{...initial,public_note:'注意肩胛',shared_at:2,coach_id:'coach',coach_reviewed_at:2}}}
  }
  let confirms=0
  const dialog={confirm(){confirms++;return Promise.resolve({confirm:confirms>1})},alert(){return Promise.resolve({confirm:true})}}
  const load=(id)=>id.endsWith('trainingApi')?api:id.endsWith('dialog')?dialog:id.endsWith('speechComposer')?{createSpeechComposer(){return{}},MOCK_DEMO:{}}:id.endsWith('interaction')?{reducedMotion(){return false}}:id.endsWith('time')?{todayKey(){return '2026-12-20'}}:id.endsWith('voiceApi')?{parseText:async()=>({data:{session_summary:'总结'}})}:{}
  vm.runInNewContext(fs.readFileSync(path.join(root,'pages/record/index.js'),'utf8'),{Page:p=>{page=p},require:load,getApp:()=>({toast(){}}),wx:{}})
  page.setData=function(values){Object.assign(this.data,values)};page.setData({session:initial,sessions:[initial],student:'学员',publicNote:'注意肩胛'})
  page._pendingWrites={'set:a':()=>api.updateActualSet(),'set:b':()=>api.updateActualSet()}
  await page.onPublishReview()
  page.onPublishReview()
  for(let n=0;n<30&&reviews===0;n++) await new Promise(resolve=>setImmediate(resolve))
  assert.equal(writes,2);assert.equal(reviews,1);assert.equal(page.data.syncing,false)
})
