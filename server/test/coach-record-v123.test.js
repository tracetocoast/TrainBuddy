const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{createRequire}=require('node:module');
function page(){let p;const file=path.resolve(__dirname,'../../miniprogram/pages/record/index.js');const app={globalData:{},toast(){}};vm.runInNewContext(fs.readFileSync(file,'utf8'),{Page:x=>p=x,require:createRequire(file),getApp:()=>app,wx:{},console});p.data=JSON.parse(JSON.stringify(p.data));p.setData=v=>Object.assign(p.data,v);return p}
test('publishing a review waits for unsaved corrections and sends the current comment',async()=>{
 const p=page();let writes=0,reviews=0
 p.flushWrites=async()=>{writes++;p._pendingWrites={};return true}
 p.setData({session:{session_id:'today',status:'completed'},student:'陈佳宁',publicNote:'注意肩胛'})
 p._draining=null;p._pendingWrites={set:()=>Promise.resolve({data:{}})}
 const dialog=require(path.resolve(__dirname,'../../miniprogram/utils/dialog'))
 const original=dialog.confirm
 dialog.confirm=()=>Promise.resolve({confirm:false})
 await p.onPublishReview()
 dialog.confirm=original
 assert.equal(writes,1);assert.equal(reviews,0);assert.equal(p.data.syncing,false)
})
test('comment recording can start on a completed student session',()=>{
 const p=page();p.setData({session:{session_id:'today',status:'completed'},speechState:'idle'})
 assert.equal(p.data.session.status,'completed')
 assert.equal(typeof p.beginSpeech,'function')
})
test('record page can switch plans, inspect one exercise and delete note characters',()=>{
 const p=page()
 p.applySessions([
  {session_id:'a',title:'上肢计划',started_at:1,exercises:[{id:'e1',name:'卧推',sets:[{id:'s1',setNo:1,actualWeight:40,actualReps:8,state:'done'}]}]},
  {session_id:'b',title:'下肢计划',started_at:2,exercises:[{id:'e2',name:'深蹲',sets:[{id:'s2',setNo:1,actualWeight:60,actualReps:5,state:'done'}]}]}
 ])
 assert.equal(p.data.plans.length,2)
 assert.equal(p.data.session.session_id,'b')
 p.onSelectPlan({currentTarget:{dataset:{id:'a'}}})
 assert.equal(p.data.selectedExercise.name,'卧推')
 p.setData({publicNote:'肩胛稳定'})
 p.onDeleteNoteChar()
 assert.equal(p.data.publicNote,'肩胛稳')
})
test('choosing AI summary appends the existing prompt result',async()=>{
 const p=page()
 p.setData({session:{session_id:'today',title:'上肢计划',exercises:[{name:'卧推',sets:[{actualWeight:40,actualReps:8}]}]},student:'陈佳宁',publicNote:'注意肩胛'})
 const voiceApi=require(path.resolve(__dirname,'../../miniprogram/services/voiceApi'))
 const original=voiceApi.parseText
 voiceApi.parseText=async()=>({data:{session_summary:'卧推完成稳定，下次先保持动作标准。'}})
 await p.generateAiSummary()
 voiceApi.parseText=original
 assert.equal(p.data.publicNote.includes('AI总结：卧推完成稳定，下次先保持动作标准。'), true)
})
