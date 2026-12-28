const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),vm=require('node:vm');
const {report,history,splitHistory}=require('../../miniprogram/utils/trainingReport');
const make=(id='a')=>({session_id:id,student_id:'s',source_type:'coach_post_session',status:'completed',shared_at:1,business_date:'2026-11-09',public_note:'公开',private_note:'secret',exercises:[{id:'e',name:'动作',sets:[{id:'1',actualWeight:null,actualReps:5,state:'pending'},{id:'2',actualWeight:0,actualReps:0,state:'done'},{id:'3',actualWeight:45,actualReps:6,state:'skipped'}]}]});
test('report whitelist preserves null, zero, distinct group states and excludes private data',()=>{const r=report(make(),'s');assert.equal(r.exercises[0].sets[0].weight,'未记录');assert.equal(r.exercises[0].sets[1].weight,'0 kg');assert.equal(r.completedSets,1);assert.equal(r.exercises[0].sets[2].state,'未做');assert.ok(!JSON.stringify(r).includes('secret'));assert.ok(!('volumeKg' in r));});
test('unpublished, draft and other student reports fail closed',()=>{for(const patch of [{shared_at:null},{status:'draft'},{student_id:'other'}])assert.throws(()=>report({...make(),...patch},'s'));});
test('two sessions on one day stay distinct and duplicates are removed',()=>{const rows=history([make('b'),make('a'),make('a'),{...make('old'),business_date:'2026-11-08'}],'s');assert.equal(rows.length,3);assert.equal(rows[2].id,'old');assert.notEqual(rows[0].id,rows[1].id);});
test('late report response after account switch never renders private account data',async()=>{let p,resolve;const app={globalData:{session:{user:{userId:'s'}}}};vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../../miniprogram/pages/training-report/index.js'),'utf8'),{Page:x=>p=x,getApp:()=>app,wx:{},require:id=>id.includes('trainingApi')?{getSession:()=>new Promise(r=>resolve=r)}:id.includes('guard')?{requireLogin:()=>true}:{report}});p.data={};p.setData=v=>Object.assign(p.data,v);p.sessionId='a';const waiting=p.reload();app.globalData.session.user.userId='other';resolve({data:make()});await waiting;assert.equal(p.data.report,null);});
test('idle workout keeps plans and a fixed add button without embedding report history',()=>{
 const root=path.resolve(__dirname,'../../miniprogram')
 const wxml=fs.readFileSync(path.join(root,'pages/workout/index.wxml'),'utf8')
 const idle=wxml.split('<block wx:else>')[0]
 assert.equal(idle.includes('report-history'), false)
 assert.ok(!fs.existsSync(path.join(root,'components/report-history')))
 assert.ok(idle.includes('我的训练计划'))
 assert.ok(idle.includes('class="plan-add"'))
 const workoutJs=fs.readFileSync(path.join(root,'pages/workout/index.js'),'utf8')
 assert.equal(workoutJs.includes("plan-edit/index?new=1"), true)
 assert.equal(workoutJs.includes('createManualPlan'), false)
 const wxss=fs.readFileSync(path.join(root,'pages/workout/index.wxss'),'utf8')
 assert.match(wxss,/\.plan-add-wrap\s*\{[^}]*position:\s*fixed/)
})
test('workout add button opens a local new plan without creating a server draft',()=>{
 const urls=[]
 let page
 vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../../miniprogram/pages/workout/index.js'),'utf8'),{
  Page:p=>{page=p},
  getApp:()=>({globalData:{role:'student',session:{user:{userId:'student'}}},toast(){}}),
  wx:{navigateTo:opt=>urls.push(opt.url)},
  require:id=>id.endsWith('/interaction')?require('../../miniprogram/utils/interaction'):id.endsWith('/trainingApi')?{createManualPlan:()=>{throw new Error('should not create')}}:id.endsWith('/guard')?{requireLogin:()=>true}:id.endsWith('/role')?{syncRoleBar(){}}:id.endsWith('/time')?require('../../miniprogram/utils/time'):id.endsWith('/planSchedule')?require('../../miniprogram/utils/planSchedule'):id.endsWith('/dialog')?{}:{}
 })
 page.onCreatePlan()
 assert.equal(urls[0], '/pages/plan-edit/index?new=1')
})
test('history preview hides the featured coach report and collapses extra rows',()=>{
 const items=[
  {id:'coach',coachReport:true,title:'课后'},
  ...Array.from({length:6},(_,i)=>({id:'self'+i,coachReport:false,title:'自主'}))
 ]
 const collapsed=splitHistory(items,false)
 assert.equal(collapsed.latest.id,'coach')
 assert.equal(collapsed.visible.length,5)
 assert.equal(collapsed.items.length,6)
 assert.equal(collapsed.canToggle,true)
 assert.ok(!collapsed.visible.some((row)=>row.id==='coach'))
 const expanded=splitHistory(items,true)
 assert.equal(expanded.visible.length,6)
 assert.equal(expanded.hiddenCount,0)
 assert.equal(expanded.canToggle,true)
})
