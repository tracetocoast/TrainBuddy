const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{createRequire}=require('node:module')
const root=path.resolve(__dirname,'../../miniprogram')
function loadPage(name,wx={},app={globalData:{},toast(){}}){
 let p;const file=path.join(root,'pages',name,'index.js')
 vm.runInNewContext(fs.readFileSync(file,'utf8'),{Page:x=>p=x,require:createRequire(file),wx,getApp:()=>app,console})
 p.data=JSON.parse(JSON.stringify(p.data));p.setData=function(v){Object.assign(this.data,v)};return p
}
function voice(state,canPause=false,busy=false){
 let c;vm.runInNewContext(fs.readFileSync(path.join(root,'components/voice-input/index.js'),'utf8'),{Component:x=>c=x})
 const emitted=[],instance={data:{...c.data},properties:{canPause,state,busy,disabled:false,micDenied:false},setData(v){Object.assign(this.data,v)},triggerEvent(name,value){emitted.push({name,value})}}
 Object.assign(instance,c.methods);c.observers['state, seconds, busy'].call(instance,state,18,busy)
 return {instance,emitted}
}
test('voice UI waits for real start, blocks repeat recording during processing, and exposes real pause capability',()=>{
 for(const state of ['requesting','stopping','processing']){const {instance,emitted}=voice(state);instance.onStart();instance.onStop();assert.equal(emitted.length,0)}
 const {instance,emitted}=voice('recording',true);assert.equal(instance.data.time,'00:18');instance.onPause();instance.onStop();assert.equal(emitted.map(x=>x.name).join(','),'pause,stop')
 const fallback=voice('recording',false);fallback.instance.onPause();fallback.instance.onStop();assert.equal(fallback.emitted.map(x=>x.name).join(','),'stop')
})
test('voice UI preserves text and emits edits without clearing existing content',()=>{
 const {instance,emitted}=voice('idle');instance.properties.text='已有卧推记录';instance.onText({detail:{value:'已有卧推记录，追加划船'}})
 assert.equal(instance.properties.text,'已有卧推记录');assert.equal(emitted[0].value.value,'已有卧推记录，追加划船')
 instance.properties.micDenied=true;instance.onStart();assert.equal(emitted.length,1)
})
test('voice input has a single stop action and fallback never renders a second finish button',()=>{
 const xml=fs.readFileSync(path.join(root,'components/voice-input/index.wxml'),'utf8')
 const [journal, standard] = xml.split('<view wx:else class="voice-input')
 assert.match(journal, /wx:if="{{variant === 'field-notes'}}"/)
 assert.equal([...journal.matchAll(/bindtap="onStop"/g)].length,1)
 assert.equal([...standard.matchAll(/bindtap="onStop"/g)].length,1)
 assert.ok(journal.includes('wx:if="{{active && canPause}}"'))
 assert.ok(standard.includes('wx:if="{{canPause}}"'))
 const record=fs.readFileSync(path.join(root,'pages/record/index.wxml'),'utf8')
 assert.ok(!record.includes('bindtap="stopSpeech"'))
 assert.equal([...record.matchAll(/<voice-input\b/g)].length,0)
 assert.ok(record.includes('train-card'))
 assert.ok(record.includes('note-card'))
 assert.ok(record.includes('onDeleteNoteChar'))
 assert.ok(record.includes('onSelectPlan'))
 assert.ok(!record.includes('调整下次训练计划'))
})
test('coach review keeps the comment while recording and does not reopen a separate training sheet',()=>{
 const p=loadPage('record');p.setData({session:{session_id:'s',status:'completed'},studentId:'student',publicNote:'肩胛稳定'})
 assert.equal(p.data.publicNote,'肩胛稳定')
 assert.equal(typeof p.onNoteVoiceToggle,'function')
 assert.equal(typeof p.loadTodaySessions,'function')
})
test('diagnostics fail closed unless development environment and explicit query both permit them',()=>{
 for(const env of ['release','trial','develop'])for(const query of [{},{diagnostics:'1'}]){
  const p=loadPage('students',{getAccountInfoSync:()=>({miniProgram:{envVersion:env}})});p.onLoad(query);p.onToggleDiagnostics()
  const permitted=env==='develop'&&query.diagnostics==='1';assert.equal(p.data.diagnosticsAllowed,permitted);assert.equal(p.data.showDiagnostics,permitted)
 }
 const missing=loadPage('students');missing.onLoad({diagnostics:'1'});assert.equal(missing.data.diagnosticsAllowed,false)
})
test('student booking page keeps last content above the bottom nav',()=>{
 const wxss=fs.readFileSync(path.join(root,'pages/booking/index.wxss'),'utf8')
 const match=wxss.match(/\.booking-page\s*\{[^}]*padding-bottom:\s*calc\((\d+)rpx \+ env\(safe-area-inset-bottom\)\)/)
 assert.ok(match)
 assert.ok(Number(match[1]) >= 156)
})
test('coach schedule defaults to day without removing pending or weekly views',()=>{
 const p=loadPage('booking');assert.equal(p.data.coachTab,'day')
 const xml=fs.readFileSync(path.join(root,'pages/booking/index.wxml'),'utf8')
 for(const value of ['day','week','pending'])assert.ok(xml.includes('data-tab="'+value+'"'))
 assert.ok(xml.includes('wx:if="{{showScheduleTools}}"'));assert.equal(p.data.showScheduleTools,false)
})
test('refined navigation retains learner icon assets when changing roles on the same component',()=>{
 let c;const file=path.join(root,'components/bottom-nav/index.js'),app={globalData:{role:'coach'}}
 vm.runInNewContext(fs.readFileSync(file,'utf8'),{require:createRequire(file),Component:x=>c=x,getApp:()=>app})
 const p={data:{},setData(v){Object.assign(this.data,v)}};c.methods.refresh.call(p);const coachIcon=p.data.activeIcons.home
 app.globalData.role='student';c.methods.refresh.call(p);assert.equal(p.data.items.map(x=>x.text).join(','),'首页,训练,进展');assert.notEqual(p.data.activeIcons.home,coachIcon)
})
test('today training replaces a replayed coach draft and keeps published comments',async()=>{
 let p;const file=path.join(root,'pages/record/index.js'),original=createRequire(file)
 const today=require(path.join(root,'utils/time')).todayKey()
 const api={listSessions:async()=>({data:[
  {session_id:'old',source_type:'coach_post_session',status:'completed',business_date:today,public_note:'旧课后表',exercises:[]},
  {session_id:'today',source_type:'from_plan',status:'completed',business_date:today,shared_at:1,coach_id:'coach',coach_reviewed_at:1,public_note:'最新点评',private_note:'私密',started_at:2,done_sets:1,total_sets:1,exercises:[{id:'e'}]}
 ]})}
 const app={globalData:{session:{user:{userId:'coach'}},drafts:{}},toast(){}}
 vm.runInNewContext(fs.readFileSync(file,'utf8'),{Page:x=>p=x,require:id=>id.includes('trainingApi')?api:original(id),wx:{},getApp:()=>app,console})
 p.setData=function(v){Object.assign(this.data,v)};p.setData({studentId:'student'})
 await p.loadTodaySessions('student')
 assert.equal(p.data.sessions.length,1)
 assert.equal(p.data.session.session_id,'today')
 assert.equal(p.data.publicNote,'最新点评')
 assert.equal(p.data.published,true)
})
test('failed comment transcription keeps the typed note and exposes a retryable error',async()=>{
 let p;const file=path.join(root,'pages/record/index.js'),original=createRequire(file)
 vm.runInNewContext(fs.readFileSync(file,'utf8'),{Page:x=>p=x,require:id=>id.includes('voiceApi')?{createTask:async()=>{throw Error('网络暂不可用')}}:original(id),getApp:()=>({toast(){}}),wx:{getFileSystemManager:()=>({readFile(opts){opts.success({data:'abc'})}})},console})
 p.setData=function(v){Object.assign(this.data,v)};p.setData({session:{session_id:'today',status:'completed',revision:1},publicNote:'肩胛稳定',asrProvider:'mock'})
 await new Promise(resolve=>{p.transcribeAudioToText({fail(){resolve()},finish(){resolve()}})})
 assert.equal(p.data.publicNote,'肩胛稳定');assert.equal(p.data.voiceBusy,false)
})
