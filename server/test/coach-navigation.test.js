const {test}=require('node:test')
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const {createRequire}=require('node:module')
const root=path.join(__dirname,'../../miniprogram')
function loadPage(name,wx={}){
 let page
 const file=path.join(root,'pages',name,'index.js')
 vm.runInNewContext(fs.readFileSync(file,'utf8'),{require:createRequire(file),Page:p=>page=p,wx,getApp:()=>global.getApp(),console})
 page.data=JSON.parse(JSON.stringify(page.data));page.setData=function(v){Object.assign(this.data,v)}
 return page
}
test('role choice is absent from all routed page templates',()=>{
 const routes=JSON.parse(fs.readFileSync(path.join(root,'app.json'),'utf8')).pages
 for(const route of routes)assert.ok(!fs.readFileSync(path.join(root,route+'.wxml'),'utf8').includes('<role-switcher'),route)
})
test('each role exposes exactly its three task-oriented primary tabs and profile remains reachable',()=>{
 let component
 const file=path.join(root,'components/bottom-nav/index.js')
 for(const role of ['coach','student']){
  vm.runInNewContext(fs.readFileSync(file,'utf8'),{require:createRequire(file),Component:c=>component=c,getApp:()=>({globalData:{role}})})
  const instance={data:{},setData(v){Object.assign(this.data,v)}}
  component.methods.refresh.call(instance)
  const items=instance.data.items
  assert.equal(items.length,3)
  assert.equal(items.map(x=>x.text).join(','),role==='coach'?'工作台,学员,日程':'首页,训练,进展')
  assert.ok(!items.some(x=>x.path==='/pages/profile/index'))
  if(role==='coach')assert.ok(items.some(x=>x.key==='students'))
 }
 const home=fs.readFileSync(path.join(root,'pages/home/index.wxml'),'utf8')
 assert.ok(home.includes('bindtap="goCourseRecord"'))
 assert.ok(!home.includes('记录训练'))
 assert.ok(home.includes('bindtap="goProfile"'))
})
test('student selected nav uses brand gold and coach uses bronze',()=>{
 const decode=uri=>Buffer.from(uri.split(',')[1],'base64').toString('utf8')
 const student=require(path.join(root,'assets/navigation-icons.js'))
 const coach=require(path.join(root,'assets/coach-icons.js'))
 for(const key of ['home','workout','growth']){
  assert.match(decode(student.active[key]),/#c7a45a/i)
  assert.doesNotMatch(decode(student.active[key]),/#214beb/i)
 }
 assert.match(decode(coach.bronze.home),/#9a7142/i)
 const css=fs.readFileSync(path.join(root,'components/bottom-nav/index.wxss'),'utf8')
 const active=css.split('.nav-coach')[0]
 assert.match(active,/\.nav-item\.active\s*\{[^}]*color:\s*var\(--accent\)/)
 assert.match(active,/\.nav-item\.active \.nav-icon\s*\{[^}]*background:\s*var\(--surface-raised\)/)
})
test('growth tool links select the correct existing tool detail',()=>{
 const urls=[],wx={navigateTo:x=>urls.push(x.url)}
 const growth=loadPage('growth',wx),ai=loadPage('ai',wx)
 for(const [index,tool] of ['food','posture','goal'].entries()){
  growth.goTool({currentTarget:{dataset:{tool}}})
  assert.equal(urls[index],'/pages/ai/index?tool='+tool)
  ai.onLoad({tool});assert.equal(ai.data.toolSwiperCurrent,index)
 }
 growth.goTool({currentTarget:{dataset:{tool:'invalid'}}});assert.equal(urls.length,3)
 const profile=fs.readFileSync(path.join(root,'pages/profile/index.wxml'),'utf8')
 assert.ok(!profile.includes('专属工具'));assert.ok(profile.includes('账号信息'))
})
test('growth training records do not show a trailing chevron',()=>{
 const xml=fs.readFileSync(path.join(root,'pages/growth/index.wxml'),'utf8')
 const from=xml.indexOf('class="record-list"')
 const to=xml.indexOf('empty-card',from)
 assert.ok(from>=0 && to>from)
 const chunk=xml.slice(from,to)
 assert.equal(chunk.includes('entry-arrow'),false)
 assert.equal(chunk.includes('›'),false)
})
test('native window colors follow the current skin',()=>{
  const theme=require('../../miniprogram/utils/theme')
  assert.equal(theme.colors('light').winBg,'#ffffff')
  assert.equal(theme.colors('dark').winBg,'#090909')
  assert.equal(theme.colors('rose').winBg,'#fffafa')
  assert.equal(theme.colors('rose').skinClass,'skin-rose')
  const prev=global.wx
  const calls=[]
  global.wx={
    getStorageSync:()=>'dark',
    setNavigationBarColor(opt){calls.push(['nav',opt.backgroundColor])},
    setBackgroundColor(opt){calls.push(['win',opt.backgroundColor,opt.backgroundColorTop,opt.backgroundColorBottom])}
  }
  try{
    theme.applyNativeWindow()
    assert.deepEqual(calls[0],['nav','#090909'])
    assert.deepEqual(calls[1],['win','#090909','#090909','#090909'])
  }finally{
    if(prev===undefined) delete global.wx
    else global.wx=prev
  }
})
test('growth calendar month switch keeps week summary independent of viewed month',()=>{
 const time=require(path.join(root,'utils/time'))
 const diaryRange=require(path.join(root,'utils/diaryRange'))
 const insights=require(path.join(root,'utils/bodyInsights'))
 const growth=loadPage('growth')
 let reloads=0
 growth.reload=function(){reloads+=1}
 const today=time.todayKey()
 const current=today.slice(0,7)
 const previous=insights.moveMonth(current,-1)
 growth.data.calendarMonth=current
 growth.data.selectedDate=today
 growth.onMoveMonth({currentTarget:{dataset:{step:'-1'}}})
 assert.equal(growth.data.calendarMonth,previous)
 assert.equal(reloads,1)
 const minMonth=diaryRange.viewStart(today).slice(0,7)
 growth.data.calendarMonth=minMonth
 growth.onMoveMonth({currentTarget:{dataset:{step:'-1'}}})
 assert.equal(growth.data.calendarMonth,minMonth)
 assert.equal(reloads,1)
 const next=growth.clampSelected({from:previous+'-01',to:previous+'-28'},today)
 assert.equal(next,previous+'-01')
})
test('reduced motion switch lives only on profile settings',()=>{
 const profile=fs.readFileSync(path.join(root,'pages/profile/index.wxml'),'utf8')
 assert.match(profile,/减少动态效果与触觉/)
 assert.match(profile,/bindchange="onMotion"/)
 for(const page of ['workout','booking','diary','ai','record','plan-edit']){
  const xml=fs.readFileSync(path.join(root,'pages',page,'index.wxml'),'utf8')
  assert.equal(xml.includes('减少动态效果'),false,page)
 }
})
test('profile reduced-motion preference persists for other pages',()=>{
 const prev=global.wx
 const store={}
 global.wx={getStorageSync:k=>store[k],setStorageSync:(k,v)=>{store[k]=v}}
 try{
  const profile=loadPage('profile')
  profile.onMotion({detail:{value:true}})
  assert.equal(profile.data.reduced,true)
  assert.equal(require('../../miniprogram/utils/interaction').reducedMotion(),true)
  profile.onMotion({detail:{value:false}})
  assert.equal(profile.data.reduced,false)
  assert.equal(require('../../miniprogram/utils/interaction').reducedMotion(),false)
 }finally{
  if(prev===undefined) delete global.wx
  else global.wx=prev
 }
})
test('profile switches both directions only for server-granted roles and restores student subject',()=>{
 const oldGetApp=global.getApp,oldWx=global.wx
 try{
  const redirects=[],messages=[]
  const app={globalData:{role:'coach',activeSubjectId:'someone_else',session:{user:{userId:'self'},grantedRoles:['coach','student']}},persist(){this.saved=true},toast:m=>messages.push(m)}
  global.getApp=()=>app;global.wx={redirectTo:x=>redirects.push(x.url)}
  const profile=loadPage('profile');profile.route='pages/profile/index'
  profile.onSwitchRole();assert.equal(app.globalData.role,'student');assert.equal(app.globalData.activeSubjectId,'self');assert.equal(redirects[0],'/pages/home/index');assert.ok(app.saved)
  profile.onSwitchRole();assert.equal(app.globalData.role,'coach')
  app.globalData.role='student';app.globalData.session.grantedRoles=['student']
  profile.onSwitchRole();assert.equal(app.globalData.role,'student');assert.equal(redirects.length,2);assert.equal(messages.length,1)
 }finally{global.getApp=oldGetApp;global.wx=oldWx}
})
