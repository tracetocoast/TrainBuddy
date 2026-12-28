// Frontend recording controls. Live Qwen frames are forwarded by the page.
const MOCK_DEMO = '深蹲 60公斤 10次 4组'
let owner = null
function createSpeechComposer(hooks) {
  const h=hooks||{}, lease={}
  let mode='none', recorder=null, manager=null, baseText='', recording=false, started=false, paused=false, stopping=false, destroyed=false
  let simulatePartial=false, liveMode=false, liveReleased=false, simTimer=null, stopTimer=null, stopGraceMs=2500, simText='', livePiece='', committedLive=''
  const current=()=>!destroyed && owner===lease
  function clearSim(){ if(simTimer){ if(typeof clearInterval==='function') clearInterval(simTimer); simTimer=null } }
  function clearStopTimer(){ if(stopTimer){ if(typeof clearTimeout==='function') clearTimeout(stopTimer); stopTimer=null } }
  function liveDelta(){
    const live = String(livePiece || '')
    const committed = String(committedLive || '')
    if (!committed) return live
    if (live.indexOf(committed) === 0) return live.slice(committed.length)
    if (committed.indexOf(live) === 0) return ''
    return live
  }
  function emitPartial(){ h.onPartial && h.onPartial(joinText(baseText, liveDelta())) }
  function startedNow(){
    if(!current()||started)return
    if(stopping){
      try{(mode==='wechatSI'?manager:recorder).stop()}catch(_){}
      return
    }
    started=true
    h.onStart&&h.onStart({mode,canPause:mode==='recorder'&&!liveMode&&typeof recorder.pause==='function'&&typeof recorder.resume==='function'})
    if(simulatePartial) startSim()
  }
  function startSim(){
    clearSim()
    simText=''
    livePiece=''
    const chars = Array.from(MOCK_DEMO)
    let i = 0
    simTimer = setInterval(() => {
      if(!current()||paused||stopping) return
      if(i >= chars.length){ clearSim(); return }
      simText += chars[i++]
      livePiece = simText
      emitPartial()
    }, 70)
  }
  function end(error){if(!current())return;clearSim();clearStopTimer();recording=false;paused=false;started=false;stopping=false;simulatePartial=false;liveMode=false;liveReleased=false;livePiece='';committedLive='';h.onEnd&&h.onEnd({mode,error:!!error});owner=null}
  function error(e){if(!current())return;h.onError&&h.onError(e||{message:'录音失败'});end(true)}
  function finish(piece){if(!current())return;if(piece) livePiece=piece;h.onFinal&&h.onFinal(joinText(baseText, liveDelta()));end()}
  function releaseLive(res){
    if(!current()||liveReleased)return
    liveReleased=true
    clearStopTimer()
    recording=false;paused=false;started=false
    const payload={tempFilePath:res&&res.tempFilePath,baseText,finish,fail:error,audioFormat:'pcm',sampleRate:16000}
    h.onProcessing&&h.onProcessing()
    if(h.onLiveStop)h.onLiveStop(payload)
    else if(payload.tempFilePath&&h.onNeedAsr)h.onNeedAsr(payload)
    else finish(livePiece||'')
  }
  function bindRecorder(){
    recorder=wx.getRecorderManager();mode='recorder'
    recorder.onStart&&recorder.onStart(startedNow)
    recorder.onPause&&recorder.onPause(()=>{if(!current())return;paused=true;h.onPause&&h.onPause()})
    recorder.onResume&&recorder.onResume(()=>{if(!current())return;paused=false;h.onResume&&h.onResume()})
    recorder.onInterruptionBegin&&recorder.onInterruptionBegin(()=>{if(!current())return;paused=true;h.onPause&&h.onPause({interrupted:true})})
    if(recorder.onFrameRecorded)recorder.onFrameRecorded(res=>{
      if(!current()||!liveMode||paused)return
      if(!res||!res.frameBuffer)return
      h.onLiveFrame&&h.onLiveFrame(res)
    })
    recorder.onStop(res=>{
      if(!current())return
      clearStopTimer()
      recording=false;paused=false;started=false
      if(simulatePartial){ finish(simText || MOCK_DEMO); return }
      if(liveMode){ releaseLive(res); return }
      if(!res||!res.tempFilePath)return error({message:'未拿到录音文件，请重试或手填'})
      h.onProcessing&&h.onProcessing()
      if(h.onNeedAsr)h.onNeedAsr({tempFilePath:res.tempFilePath,baseText,finish,fail:error})
      else finish('')
    })
    recorder.onError(error)
  }
  function init(){
    if(mode==='recorder' && recorder)return true
    if(!liveMode){
      try {
        if(typeof requirePlugin==='function'){
          const plugin=requirePlugin('WechatSI')
          if(plugin&&plugin.getRecordRecognitionManager){
            manager=plugin.getRecordRecognitionManager();mode='wechatSI'
            manager.onStart=startedNow
            manager.onRecognize=res=>{if(!current())return;startedNow();livePiece=(res&&res.result)||'';emitPartial()}
            manager.onStop=res=>{if(!current())return;finish(res&&res.result)}
            manager.onError=error
            return true
          }
        }
      }catch(_){}
    }
    try {
      bindRecorder()
      return true
    }catch(e){return false}
  }
  function start(text, opts){
    if(destroyed||owner||recording)return false
    owner=lease;baseText=text||'';recording=true;started=false;paused=false;stopping=false
    liveMode=!!(opts && opts.live)
    liveReleased=false
    stopGraceMs=Number(opts && opts.stopGraceMs) || 2500
    simulatePartial=!!(opts && opts.simulatePartial) && !liveMode
    simText='';livePiece='';committedLive=''
    clearStopTimer()
    if(!init()){error({message:'设备不支持录音',micDenied:true});return false}
    h.onRequest&&h.onRequest({mode})
    try {
      if(mode==='wechatSI')manager.start({duration:60000,lang:'zh_CN'})
      else if(liveMode){
        if(recorder&&recorder.onFrameRecorded)recorder.onFrameRecorded(res=>{
          if(!current()||!liveMode||paused)return
          if(!res||!res.frameBuffer)return
          h.onLiveFrame&&h.onLiveFrame(res)
        })
        recorder.start({duration:60000,sampleRate:16000,numberOfChannels:1,encodeBitRate:48000,format:'pcm',frameSize:2})
      }
      else recorder.start({duration:60000,sampleRate:16000,numberOfChannels:1,encodeBitRate:48000,format:'mp3'})
      return true
    }catch(e){error(e);return false}
  }
  function stop(){
    if(!current()||!recording||stopping)return false
    stopping=true;clearSim();h.onStopping&&h.onStopping()
    try{(mode==='wechatSI'?manager:recorder).stop()}catch(e){error(e);return false}
    if(liveMode && typeof setTimeout==='function'){
      stopTimer=setTimeout(()=>{
        if(!current()||!stopping)return
        try{recorder&&recorder.stop()}catch(_){}
        releaseLive(null)
      }, stopGraceMs)
    }
    return true
  }
  function forceEnd(){
    if(!current())return false
    clearSim()
    clearStopTimer()
    try{(mode==='wechatSI'?manager:recorder).stop()}catch(_){}
    if(liveMode){ stopping=true; releaseLive(null); return true }
    error({message:'录音已结束'})
    return true
  }
  function pause(){if(!current()||!started||paused||stopping||mode!=='recorder'||liveMode||typeof recorder.pause!=='function')return false;try{recorder.pause();return true}catch(e){h.onError&&h.onError(e);return false}}
  function resume(){if(!current()||!paused||stopping||mode!=='recorder'||liveMode||typeof recorder.resume!=='function')return false;try{recorder.resume();return true}catch(e){h.onError&&h.onError(e);return false}}
  function setBase(text){ if(!current()) return; baseText = text || ''; committedLive = livePiece || '' }
  function setLivePiece(piece){ if(!current()) return; livePiece = piece || ''; emitPartial() }
  function destroy(){const stopActive=current()&&recording;destroyed=true;clearSim();clearStopTimer();if(owner===lease)owner=null;if(stopActive)try{(mode==='wechatSI'?manager:recorder).stop()}catch(_){} }
  return {start,stop,forceEnd,pause,resume,destroy,setBase,setLivePiece,getMode:()=>mode,isRecording:()=>recording,MOCK_DEMO}
}

function joinText(base, piece) {
  const b = String(base || '')
  const p = String(piece || '')
  if (!p) return b
  if (!b) return p
  if (b.endsWith(p)) return b
  const needSpace = !/\s$/.test(b) && !/^[,.，。、\s]/.test(p)
  return b + (needSpace ? (/\n$/.test(b) ? '' : ' ') : '') + p
}

module.exports = { createSpeechComposer, MOCK_DEMO }
