const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const root=path.resolve(__dirname,'../../miniprogram')
function recording(){
 const events={},calls=[]
 const recorder={start(){calls.push('start')},stop(){calls.push('stop')},pause(){calls.push('pause')},resume(){calls.push('resume')}}
 for(const name of ['Start','Stop','Error','Pause','Resume','InterruptionBegin'])recorder['on'+name]=fn=>{events[name]=fn}
 const context={module:{exports:{}},wx:{getRecorderManager:()=>recorder}}
 vm.runInNewContext(fs.readFileSync(path.join(root,'utils/speechComposer.js'),'utf8'),context)
 return {create:context.module.exports.createSpeechComposer,events,calls}
}
test('recording waits for native start, supports pause, prevents double stop and holds ownership during ASR',()=>{
 const {create,events,calls}=recording();let started=0,job,final
 const a=create({onStart:()=>started++,onNeedAsr:j=>job=j,onFinal:text=>final=text}),b=create({})
 assert.equal(a.start('原有内容'),true);assert.equal(started,0);assert.equal(b.start(),false)
 events.Start();assert.equal(started,1);assert.equal(a.pause(),true);events.Pause();assert.equal(a.resume(),true);events.Resume()
 assert.equal(a.stop(),true);assert.equal(a.stop(),false);assert.equal(calls.filter(x=>x==='stop').length,1)
 events.Stop({tempFilePath:'voice.mp3'});assert.equal(b.start(),false)
 job.finish('新增内容');assert.equal(final,'原有内容 新增内容');assert.equal(b.start(),true);b.destroy()
})
test('destroyed recorder callbacks never submit audio or update the unloaded page',()=>{
 const {create,events}=recording();let writes=0
 const a=create({onNeedAsr:()=>writes++,onFinal:()=>writes++})
 a.start();a.destroy();events.Stop({tempFilePath:'voice.mp3'});events.Error({message:'late'})
 assert.equal(writes,0)
})
test('qwen live recording streams pcm frames and waits for the page to finish recognition',()=>{
 const events={},calls=[],frames=[],startOpts=[]
 const recorder={start(opts){startOpts.push(opts);calls.push('start')},stop(){calls.push('stop')}}
 for(const name of ['Start','Stop','Error','FrameRecorded'])recorder['on'+name]=fn=>{events[name]=fn}
 const context={module:{exports:{}},requirePlugin:()=>({getRecordRecognitionManager(){throw Error('plugin unused')}}),wx:{getRecorderManager:()=>recorder}}
 vm.runInNewContext(fs.readFileSync(path.join(root,'utils/speechComposer.js'),'utf8'),context)
 let liveStop,partial=''
 const composer=context.module.exports.createSpeechComposer({
  onLiveFrame:frame=>frames.push(frame.frameBuffer),
  onLiveStop:job=>{liveStop=job},
  onPartial:text=>{partial=text},
  onNeedAsr:()=>{throw Error('live path should not upload first')}
 })
 assert.equal(composer.start('原有',{live:true}),true)
 events.Start();assert.equal(startOpts[0].format,'pcm');assert.equal(startOpts[0].frameSize,2)
 events.FrameRecorded({frameBuffer:'pcm-1'})
 composer.setLivePiece('深蹲')
 composer.setBase('原有 深蹲 改过')
 composer.setLivePiece('深蹲60')
 assert.deepEqual(frames,['pcm-1']);assert.equal(partial,'原有 深蹲 改过 60')
 assert.equal(composer.pause(),false)
 assert.equal(composer.stop(),true)
 events.Stop({tempFilePath:'voice.pcm'})
 assert.equal(liveStop.audioFormat,'pcm')
 liveStop.finish('深蹲60公斤')
})
test('live recording ends even when the recorder never reports stop', async () => {
 const events={},startOpts=[]
 const recorder={start(opts){startOpts.push(opts)},stop(){}}
 for(const name of ['Start','Stop','Error','FrameRecorded'])recorder['on'+name]=fn=>{events[name]=fn}
 const context={module:{exports:{}},setTimeout,clearTimeout,wx:{getRecorderManager:()=>recorder}}
 vm.runInNewContext(fs.readFileSync(path.join(root,'utils/speechComposer.js'),'utf8'),context)
 let liveStop=null
 const composer=context.module.exports.createSpeechComposer({onLiveStop:job=>{liveStop=job}})
 assert.equal(composer.start('',{live:true,stopGraceMs:20}),true)
 events.Start()
 assert.equal(composer.stop(),true)
 await new Promise(resolve=>setTimeout(resolve,40))
 assert.equal(liveStop.audioFormat,'pcm')
 liveStop.finish('')
})
test('editing during live recognition keeps the edited text and only appends new speech',()=>{
 const events={},manager={start(){},stop(){}}
 for(const name of ['Start','Recognize','Stop','Error']) Object.defineProperty(manager,'on'+name,{set(fn){events[name]=fn}})
 const partials=[]
 const context={module:{exports:{}},requirePlugin:()=>({getRecordRecognitionManager:()=>manager}),wx:{getRecorderManager(){throw Error('recorder unused')}}}
 vm.runInNewContext(fs.readFileSync(path.join(root,'utils/speechComposer.js'),'utf8'),context)
 const composer=context.module.exports.createSpeechComposer({onPartial:text=>partials.push(text),onFinal:text=>partials.push('final:'+text)})
 assert.equal(composer.start('原有'),true)
 events.Start();events.Recognize({result:'深蹲'})
 composer.setBase('原有 深蹲 改过')
 events.Recognize({result:'深蹲60'})
 events.Stop({result:'深蹲60公斤'})
 assert.equal(partials[0],'原有 深蹲')
 assert.equal(partials[1],'原有 深蹲 改过 60')
 assert.equal(partials[2],'final:原有 深蹲 改过 60公斤')
})
function page(){
 let p;const app={globalData:{session:{user:{userId:'coach'}},drafts:{}},persist(){},toast(){}}
 vm.runInNewContext(fs.readFileSync(path.join(root,'pages/record/index.js'),'utf8'),{Page:x=>p=x,require:()=>({EXERCISE_LIBRARY:[]}),getApp:()=>app,wx:{},console,setTimeout:()=>1,clearTimeout(){}})
 p.data=JSON.parse(JSON.stringify(p.data));p.setData=function(v){Object.assign(this.data,v)}
 return {p,app}
}
test('failed field save remains pending, blocks leaving, and can be retried without losing edits',async()=>{
 const {p}=page();let fail=true,count=0
 const write=()=>{count++;if(fail)return Promise.reject(Error('断网'));return Promise.resolve({data:{session_id:'s',revision:2}})}
 assert.equal(await p.queueWrite('field',write),false);assert.equal(p.data.saveError,'断网');assert.equal(p.canLeave(),false)
 fail=false;assert.equal(await p.flushWrites(),true);assert.equal(count,2);assert.equal(p.data.session.revision,2);assert.equal(p.data.saveError,'');assert.equal(p.canLeave(),true)
})
test('field saves serialize and newer value for the same field is not discarded',async()=>{
 const {p}=page();let release;const order=[]
 const first=p.queueWrite('weight',()=>new Promise(resolve=>{release=()=>{order.push(50);resolve({data:{revision:1}})}}))
 await Promise.resolve();p.queueWrite('weight',async()=>{order.push(55);return {data:{revision:2}}});release()
 assert.equal(await first,true);assert.deepEqual(order,[50,55]);assert.equal(p.data.session.revision,2)
})
test('local review drafts are scoped to coach, student and session, including completed training',()=>{
 const {p,app}=page();p.setData({studentId:'student',session:{session_id:'one',status:'completed'},publicNote:'肩胛稳定'})
 p.saveLocalDraft();assert.equal(app.globalData.drafts['coach-review:coach:student:one'].publicNote,'肩胛稳定')
 p.setData({session:{session_id:'two',status:'completed'},publicNote:'另一次'});p.saveLocalDraft()
 assert.equal(app.globalData.drafts['coach-review:coach:student:one'].publicNote,'肩胛稳定')
 assert.equal(app.globalData.drafts['coach-review:coach:student:two'].publicNote,'另一次')
})
test('sync checks the currently focused field even before blur and rejects incomplete input',()=>{
 const {p}=page();let commits=0
 p.setData({session:{status:'in_progress'}})
 p.onFieldInput({currentTarget:{dataset:{sid:'set',field:'actualReps'}},detail:{value:''}})
 assert.equal(p.commitFieldInputs(),false)
 p.onFieldInput({currentTarget:{dataset:{sid:'set',field:'actualReps'}},detail:{value:'5'}})
 p.onSetField=e=>{commits++;assert.equal(e.detail.value,'5')}
 assert.equal(p.commitFieldInputs(),true);assert.equal(commits,1)
})
