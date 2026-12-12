const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static(path.join(__dirname, 'public')));
const rooms = new Map();
const DATA_DIR = process.env.DATA_DIR || __dirname;
fs.mkdirSync(DATA_DIR,{recursive:true});
const DB = path.join(DATA_DIR, 'rooms.json');
const makeId = () => crypto.randomUUID();
const makeCode = () => crypto.randomBytes(3).toString('hex').toUpperCase();
const token = () => crypto.randomBytes(24).toString('hex');
function secureShuffle(items){const a=[...items];for(let i=a.length-1;i>0;i--){const j=crypto.randomInt(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;}
function save(){
  try { const tmp=DB+'.tmp';fs.writeFileSync(tmp, JSON.stringify([...rooms.values()].map(r=>({...r,players:[...r.players.values()]}))));fs.renameSync(tmp,DB); }
  catch(e){ console.error('Save failed:',e.message); }
}
function load(){
  try { if(!fs.existsSync(DB)) return; for(const raw of JSON.parse(fs.readFileSync(DB,'utf8'))){
    const r={...raw,players:new Map((raw.players||[]).map(p=>[p.id,{...p,socketId:null,online:false}])), votes:raw.votes||{}, skipped:raw.skipped||{}, words:raw.words||[], ready:raw.ready||[]};
    rooms.set(r.code,r);
  }} catch(e){ console.error('Room restore failed:',e.message); }
}
load();
function publicRoom(r){
  return {code:r.code,phase:r.phase,round:r.round,players:[...r.players.values()].map(p=>({id:p.id,name:p.name,ready:p.ready,alive:p.alive,online:!!p.online,voted:!!r.votes?.[p.id],skipped:!!r.skipped?.[p.id]})),settings:r.settings,wordsVisible:r.wordsVisible,words:r.wordsVisible?r.words:[],wordTurn:r.wordOrder?.[r.wordIndex]||null,wordProgress:r.wordIndex||0,speaker:r.speaker,analysisComplete:!!r.analysisComplete,guesser:r.phase==='guess'?r.guesser:null,seconds:r.seconds,votesCast:Object.keys(r.votes||{}).length,votesSkipped:Object.keys(r.skipped||{}).length,votesRequired:alive(r).length,turnSeconds:turnSeconds(r),paused:!!r.paused,message:r.message,lastElimination:r.lastElimination||null};
}
function emitRoom(r){ io.to(r.code).emit('room:update',publicRoom(r)); save(); }
// Who voted for whom is sent to the Narrator's device only.
function emitVoteSummary(r){if(!r.hostSocketId)return;const tally={};for(const id of Object.values(r.votes||{}))tally[id]=(tally[id]||0)+1;const name=id=>r.players.get(id)?.name||null;const ballots=alive(r).concat([...r.players.values()].filter(p=>!p.alive&&r.votes?.[p.id])).map(p=>({voterId:p.id,voter:p.name,target:name(r.votes?.[p.id]),skipped:!!r.skipped?.[p.id]}));io.to(r.hostSocketId).emit('host:vote-update',{tally,ballots,players:[...r.players.values()].map(p=>({id:p.id,name:p.name}))});}
const turnSeconds=r=>r.settings.turnSeconds||60;
const votingDone=r=>alive(r).every(p=>r.votes?.[p.id]||r.skipped?.[p.id]);
function hostOnly(socket,r){ return !!r && r.hostToken===socket.data.hostToken && socket.data.room===r.code; }
function alive(r){return [...r.players.values()].filter(p=>p.alive);}
function winCheck(r){
  const ps=alive(r), im=ps.filter(p=>p.role==='imposter').length, sv=ps.length-im;
  if(im===0){r.phase='ended';r.message='فاز فريق SV';return true;}
  if(im>=sv){r.phase='ended';r.message='فاز فريق IMPOSTER';return true;}
  return false;
}
function startAnalysis(r){
  const players=secureShuffle(alive(r));
  if(!players.length){r.speaker=null;r.speakerOrder=[];r.speakerIndex=0;r.seconds=0;r.analysisComplete=true;return;}
  let starters=players.filter(p=>p.id!==r.lastStarter);
  if(!starters.length)starters=players;
  if(r.round===1){const sv=starters.filter(p=>p.role==='sv');if(sv.length)starters=sv;}
  const first=starters[crypto.randomInt(starters.length)];
  r.speakerOrder=[first,...players.filter(p=>p.id!==first.id)].map(p=>p.id);
  r.speakerIndex=0;r.speaker=first.id;r.seconds=turnSeconds(r);r.paused=false;r.analysisComplete=false;r.lastStarter=first.id;
}
function advanceSpeaker(r){
  if(r.phase!=='analysis'||r.analysisComplete)return;
  r.speakerIndex=(r.speakerIndex||0)+1;
  if(r.speakerIndex>=r.speakerOrder.length){r.speaker=null;r.seconds=0;r.analysisComplete=true;r.message='انتهت مرحلة التحليل. يمكن بدء التصويت.';return;}
  r.speaker=r.speakerOrder[r.speakerIndex];r.seconds=turnSeconds(r);r.paused=false;
}
function sendCard(p,r){const s=p.socketId&&io.sockets.sockets.get(p.socketId);if(s&&p.role&&p.alive)s.emit('player:card',{role:p.role,word:p.role==='sv'?r.word:null,hint:p.role==='imposter'?r.hint:null,partner:p.partner});}
io.on('connection',socket=>{
 // A malformed request must never crash the server.
 const on=(event,handler)=>socket.on(event,(...args)=>{
  const cb=typeof args[args.length-1]==='function'?args.pop():undefined;
  const data=args[0]&&typeof args[0]==='object'?args[0]:{};
  try{handler(data,cb);}catch(e){console.error(event,e.message);cb?.({ok:false,error:'طلب غير صالح'});}
 });
 on('room:create',({settings}={},cb)=>{
  let c;do{c=makeCode()}while(rooms.has(c));const hostToken=token();
  const r={code:c,hostToken,players:new Map(),settings:{count:Math.max(3,Math.min(30,+settings?.count||12)),imposters:Math.max(1,Math.min(8,+settings?.imposters||1))},phase:'lobby',round:0,word:'',hint:'',words:[],wordsVisible:false,votes:{},speaker:null,seconds:60,message:'',lastStarter:null,guesser:null,skipped:{},paused:false,wordOrder:[],wordIndex:0,speakerOrder:[],speakerIndex:0,analysisComplete:false};
  rooms.set(c,r);socket.join(c);socket.data.room=c;socket.data.hostToken=hostToken;r.hostSocketId=socket.id;cb?.({ok:true,code:c,hostToken});emitRoom(r);
 });
 on('narrator:resume',({code:c,hostToken},cb)=>{const r=rooms.get((c||'').toUpperCase());if(!r||r.hostToken!==hostToken)return cb?.({ok:false,error:'بيانات الإدارة غير صحيحة'});socket.join(r.code);socket.data.room=r.code;socket.data.hostToken=hostToken;r.hostSocketId=socket.id;cb?.({ok:true,room:publicRoom(r),secret:{word:r.word,hint:r.hint,roles:[...r.players.values()].map(p=>({id:p.id,name:p.name,role:p.role,partner:p.partner,alive:p.alive}))}});emitVoteSummary(r);});
 on('room:join',({code:c,name,playerToken},cb)=>{
  const r=rooms.get((c||'').toUpperCase());if(!r)return cb?.({ok:false,error:'الغرفة غير موجودة'});
  const cleanName=String(name||'').trim().slice(0,24);if(!cleanName)return cb?.({ok:false,error:'اكتب اسمك'});
  let p=playerToken?[...r.players.values()].find(x=>x.token===playerToken):null;
  
  if(!p){if(r.phase!=='lobby')return cb?.({ok:false,error:'اللعبة بدأت ولا يمكن الانضمام الآن'});if(r.players.size>=r.settings.count)return cb?.({ok:false,error:'الغرفة ممتلئة'});p={id:makeId(),token:token(),name:cleanName,socketId:null,online:false,ready:false,alive:true,role:null,partner:null};r.players.set(p.id,p);}
  if(p.socketId){const old=io.sockets.sockets.get(p.socketId);if(old && old.id!==socket.id)old.disconnect(true);}
  p.socketId=socket.id;p.online=true;socket.join(r.code);socket.data.room=r.code;socket.data.player=p.id;
  cb?.({ok:true,code:r.code,playerId:p.id,playerToken:p.token,room:publicRoom(r)});if(r.phase!=='lobby'&&p.alive)sendCard(p,r);emitRoom(r);
 });
 on('narrator:start',({code:c,word,hint,imposters,seconds},cb)=>{
  const r=rooms.get((c||'').toUpperCase());if(!hostOnly(socket,r))return cb?.({ok:false,error:'هذه الصلاحية للـNarrator فقط'});
  const ps=[...r.players.values()];if(r.phase!=='lobby')return cb?.({ok:false,error:'اللعبة بدأت بالفعل'});if(ps.length<3)return cb?.({ok:false,error:'يلزم 3 لاعبين على الأقل'});if(ps.length!==r.settings.count)return cb?.({ok:false,error:`يلزم اكتمال عدد اللاعبين: ${ps.length}/${r.settings.count}`});
  const secretWord=String(word||'').trim(),secretHint=String(hint||'').trim();if(!secretWord||!secretHint)return cb?.({ok:false,error:'أدخل الكلمة والـHint'});
  const n=Math.max(1,Math.min(ps.length-1,+imposters||r.settings.imposters));r.word=secretWord;r.hint=secretHint;r.settings.imposters=n;r.settings.turnSeconds=Math.max(10,Math.min(600,Math.round(+seconds)||60));
  const shuffled=secureShuffle(ps);shuffled.forEach((p,i)=>{p.role=i<n?'imposter':'sv';p.partner=null;p.alive=true;p.ready=false;});const impostersList=shuffled.filter(p=>p.role==='imposter');for(const p of impostersList){p.partner=impostersList.filter(q=>q.id!==p.id).map(q=>q.name).join('، ')||null;}
  r.phase='reveal';r.round=1;r.words=[];r.wordsVisible=false;r.votes={};r.skipped={};r.message='افتح ظرفك واقرأ بطاقتك ثم اضغط تم';cb?.({ok:true,secret:{word:r.word,hint:r.hint,roles:ps.map(p=>({id:p.id,name:p.name,role:p.role,partner:p.partner,alive:p.alive}))}});emitRoom(r);for(const p of ps)sendCard(p,r);
 });
 on('player:ready',()=>{const r=rooms.get(socket.data.room),p=r?.players.get(socket.data.player);if(!p||r.phase!=='reveal')return;p.ready=true;emitRoom(r);});
 on('narrator:words-start',({code:c},cb)=>{const r=rooms.get((c||'').toUpperCase());if(!hostOnly(socket,r))return cb?.({ok:false});if(r.phase!=='reveal')return cb?.({ok:false});if(alive(r).some(p=>!p.ready))return cb?.({ok:false,error:'لم يضغط كل اللاعبين على «تم» بعد'});r.phase='words';r.words=[];r.wordsVisible=false;r.wordOrder=alive(r).map(p=>p.id);r.wordIndex=0;cb?.({ok:true});emitRoom(r);});
 on('narrator:add-word',({code:c,playerId,word},cb)=>{const r=rooms.get((c||'').toUpperCase());if(!hostOnly(socket,r)||r.phase!=='words')return cb?.({ok:false});const p=r.players.get(playerId),w=String(word||'').trim().slice(0,100);if(!p||!p.alive||!w)return cb?.({ok:false,error:'اختر لاعباً واكتب كلمته'});if(r.wordOrder?.[r.wordIndex]!==playerId)return cb?.({ok:false,error:'سجّل كلمة اللاعب المحدد في الدور فقط'});const old=r.words.find(x=>x.playerId===playerId);if(old)old.word=w;else r.words.push({playerId,name:p.name,word:w});r.wordIndex++;cb?.({ok:true});emitRoom(r);});
 on('narrator:finish-words',({code:c},cb)=>{const r=rooms.get((c||'').toUpperCase());if(!hostOnly(socket,r))return cb?.({ok:false});const ps=alive(r);if(r.phase!=='words'||r.words.length!==ps.length)return cb?.({ok:false,error:'أكمل تسجيل كلمات جميع اللاعبين'});r.wordsVisible=true;r.phase='analysis';startAnalysis(r);cb?.({ok:true});emitRoom(r);});
 on('narrator:next-speaker',({code:c},cb)=>{const r=rooms.get((c||'').toUpperCase());if(!hostOnly(socket,r)||r.phase!=='analysis'||r.analysisComplete)return cb?.({ok:false});advanceSpeaker(r);cb?.({ok:true});emitRoom(r);});
 on('narrator:vote-phase',({code:c},cb)=>{const r=rooms.get((c||'').toUpperCase());if(!hostOnly(socket,r)||r.phase!=='analysis'||!r.analysisComplete)return cb?.({ok:false,error:'يجب أن ينتهي كل اللاعبين من الكلام أولاً'});r.phase='vote';r.votes={};r.skipped={};cb?.({ok:true});emitRoom(r);emitVoteSummary(r);});
 on('player:vote',({targetId},cb)=>{const r=rooms.get(socket.data.room);if(!r||r.phase!=='vote')return cb?.({ok:false});const voter=r.players.get(socket.data.player),target=r.players.get(targetId);if(!voter?.alive||!target?.alive||voter.id===target.id)return cb?.({ok:false,error:'تصويت غير صالح'});if(r.skipped?.[voter.id])return cb?.({ok:false,error:'Narrator تخطى صوتك في هذه الجولة'});if(r.votes[voter.id])return cb?.({ok:false,error:'لقد سجلت تصويتك بالفعل'});r.votes[voter.id]=targetId;cb?.({ok:true});emitVoteSummary(r);emitRoom(r);});
 on('narrator:eliminate',({code:c,playerId},cb)=>{const r=rooms.get((c||'').toUpperCase());if(!hostOnly(socket,r))return cb?.({ok:false});if(r.phase==='guess')return cb?.({ok:false,error:'انتظر قرارك بشأن تخمين المحتال'});if(r.phase!=='vote')return cb?.({ok:false,error:'الإقصاء متاح في مرحلة التصويت فقط'});if(!votingDone(r))return cb?.({ok:false,error:'انتظر تصويت الجميع أو تخطَّ من لم يصوت'});const p=r.players.get(playerId);if(!p?.alive)return cb?.({ok:false,error:'اللاعب غير موجود أو مقصى'});r.message=`تم إقصاء ${p.name}`;
  if(p.role==='imposter'){r.lastElimination=null;r.phase='guess';r.guesser=p.id;r.pendingElimination=p.id;r.message=`${p.name} يقول الكلمة قدام الجميع`;}
  else {p.alive=false;r.lastElimination={name:p.name,role:p.role==='imposter'?'imposter':'sv'};winCheck(r);if(r.phase!=='ended')r.phase='round-end';}
  cb?.({ok:true});emitRoom(r);
 });
 // The Imposter says the word out loud; the Narrator judges it.
 on('narrator:guess-verdict',({code:c,correct},cb)=>{const r=rooms.get((c||'').toUpperCase());if(!hostOnly(socket,r)||r.phase!=='guess'||typeof correct!=='boolean')return cb?.({ok:false});const p=r.players.get(r.pendingElimination);r.lastElimination=p?{name:p.name,role:'imposter'}:null;
  if(correct){r.phase='ended';r.message='عرف المحتال الكلمة! فاز فريق IMPOSTER';}else{if(p)p.alive=false;r.message='فشل المحتال في معرفة الكلمة';if(!winCheck(r))r.phase='round-end';}
  cb?.({ok:true});emitRoom(r);
 });
 on('narrator:skip-vote',({code:c,playerId},cb)=>{const r=rooms.get((c||'').toUpperCase());if(!hostOnly(socket,r)||r.phase!=='vote')return cb?.({ok:false});const p=r.players.get(playerId);if(!p?.alive||r.votes[p.id])return cb?.({ok:false,error:'لا يمكن تخطي هذا اللاعب'});(r.skipped||={})[p.id]=true;cb?.({ok:true});emitVoteSummary(r);emitRoom(r);});
 on('narrator:pause',({code:c,paused},cb)=>{const r=rooms.get((c||'').toUpperCase());if(!hostOnly(socket,r)||r.phase!=='analysis'||r.analysisComplete)return cb?.({ok:false});r.paused=!!paused;cb?.({ok:true});emitRoom(r);});
 on('narrator:next-round',({code:c},cb)=>{const r=rooms.get((c||'').toUpperCase());if(!hostOnly(socket,r))return cb?.({ok:false});if(r.phase!=='round-end')return cb?.({ok:false,error:'لا يمكن بدء جولة جديدة الآن'});if(winCheck(r))return cb?.({ok:false,error:r.message});r.round++;r.phase='words';r.lastElimination=null;r.skipped={};r.words=[];r.wordsVisible=false;r.votes={};r.wordOrder=alive(r).map(p=>p.id);r.wordIndex=0;r.speaker=null;r.speakerOrder=[];r.speakerIndex=0;r.analysisComplete=false;r.paused=false;r.seconds=turnSeconds(r);r.message='جولة جديدة: ابدأ تسجيل كلمات اللاعبين';cb?.({ok:true});emitRoom(r);});
 on('narrator:room-state',({code:c},cb)=>{const r=rooms.get((c||'').toUpperCase());if(!hostOnly(socket,r))return cb?.({ok:false});cb?.({ok:true,room:publicRoom(r),secret:{word:r.word,hint:r.hint,roles:[...r.players.values()].map(p=>({id:p.id,name:p.name,role:p.role,partner:p.partner,alive:p.alive}))}});});
 on('narrator:new-game',({code:c},cb)=>{const r=rooms.get((c||'').toUpperCase());if(!hostOnly(socket,r)||r.phase!=='ended')return cb?.({ok:false,error:'اللعبة الحالية لم تنته بعد'});for(const p of r.players.values()){p.alive=true;p.ready=false;p.role=null;p.partner=null;}r.phase='lobby';r.round=0;r.word='';r.hint='';r.words=[];r.wordsVisible=false;r.wordOrder=[];r.wordIndex=0;r.votes={};r.skipped={};r.paused=false;r.speaker=null;r.speakerOrder=[];r.speakerIndex=0;r.analysisComplete=false;r.seconds=60;r.guesser=null;r.pendingElimination=null;r.lastElimination=null;r.lastStarter=null;r.message='غرفة جديدة بنفس اللاعبين. Narrator يجهّز اللعبة.';cb?.({ok:true});emitRoom(r);});
 on('narrator:declare-imposter-win',({code:c},cb)=>{const r=rooms.get((c||'').toUpperCase());if(!hostOnly(socket,r))return cb?.({ok:false});r.phase='ended';r.message='أعلن Narrator فوز فريق IMPOSTER';cb?.({ok:true});emitRoom(r);});
 socket.on('disconnect',()=>{const r=rooms.get(socket.data.room);if(!r)return;if(r.hostSocketId===socket.id)r.hostSocketId=null;if(socket.data.player){const p=r.players.get(socket.data.player);if(p&&p.socketId===socket.id){p.online=false;p.socketId=null;}}emitRoom(r);});
});
setInterval(()=>{for(const r of rooms.values()){if(r.phase==='analysis'&&!r.analysisComplete&&!r.paused&&r.seconds>0){r.seconds--;if(r.seconds===0){advanceSpeaker(r);}emitRoom(r);}}},1000);
const port=process.env.PORT||3000;server.listen(port,()=>console.log(`IMPOSTER running on ${port}`));
