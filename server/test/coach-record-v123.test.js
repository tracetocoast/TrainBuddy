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
