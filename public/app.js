const socket=io();let roomCode='',playerId='',playerToken='',hostToken='',isHost=false,room=null,secret=null,card=null;
const $=id=>document.getElementById(id),show=(id,on=true)=>$(id).classList.toggle('hidden',!on);
document.querySelectorAll('[data-art]').forEach(e=>e.innerHTML=ART[e.dataset.art]);
const call=(event,data)=>new Promise(resolve=>socket.emit(event,data,resolve));
const votingDone=()=>room.phase==='vote'&&room.players.every(p=>!p.alive||p.voted||p.skipped);
const safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fail=(res,fallback)=>{if(!res?.ok)alert(res?.error||fallback);};
const send=(event,data,fallback)=>socket.emit(event,{code:roomCode,...data},res=>fail(res,fallback));
const clock=n=>n>=60?Math.floor(n/60)+':'+String(n%60).padStart(2,'0'):String(n);
function setRoom(code){roomCode=code;$('codeLabel').textContent='ROOM '+code;$('shareCode').textContent='ROOM '+code;$('qr').src='https://api.qrserver.com/v1/create-qr-code/?size=150x150&data='+encodeURIComponent(location.origin+'/?room='+code);}
$('createBtn').onclick=()=>{show('createBox');show('joinBox',false)};$('joinToggle').onclick=()=>{show('joinBox');show('createBox',false)};
$('hostCreate').onclick=async()=>{const res=await call('room:create',{settings:{count:$('playerLimit').value}});if(!res?.ok)return alert('تعذر إنشاء الغرفة');isHost=true;hostToken=res.hostToken;localStorage.setItem('imposterHost',JSON.stringify({code:res.code,hostToken}));setRoom(res.code);show('home',false);show('game');show('hostView');const state=await call('narrator:resume',{code:roomCode,hostToken});if(state?.ok){room=state.room;secret=state.secret;render();}};
$('joinBtn').onclick=async()=>joinRoom($('joinCode').value,$('joinName').value);
async function joinRoom(code,name){const c=String(code||'').trim().toUpperCase();const old=JSON.parse(localStorage.getItem('imposterPlayer_'+c)||'null');const res=await call('room:join',{code:c,name,playerToken:old?.playerToken});if(!res?.ok)return alert(res?.error||'تعذر الدخول');isHost=false;playerId=res.playerId;playerToken=res.playerToken;localStorage.setItem('imposterPlayer_'+c,JSON.stringify({playerToken,name}));setRoom(res.code);history.replaceState(null,'','?room='+res.code);room=res.room;show('home',false);show('game');show('playerView');$('welcome').textContent='مرحباً '+name;render();}
const params=new URLSearchParams(location.search);if(params.get('room')){$('joinCode').value=params.get('room');show('joinBox');show('createBox',false);try{const saved=JSON.parse(localStorage.getItem('imposterPlayer_'+params.get('room').toUpperCase())||'null');if(saved?.playerToken&&saved?.name){$('joinName').value=saved.name;joinRoom(params.get('room'),saved.name);}}catch{}}
// Restore Narrator control after refreshing the admin device.
try{const saved=JSON.parse(localStorage.getItem('imposterHost')||'null');if(!params.get('room')&&saved?.code&&saved?.hostToken){(async()=>{const res=await call('narrator:resume',saved);if(res?.ok){isHost=true;hostToken=saved.hostToken;setRoom(saved.code);room=res.room;secret=res.secret;show('home',false);show('game');show('hostView');render();}})();}}catch{}
// After a dropped connection (locked phone, weak network) take the same seat again.
let dropped=false;
socket.on('disconnect',()=>{dropped=true;});
socket.on('connect',async()=>{
 if(!dropped||!roomCode)return;dropped=false;
 let res;
 if(isHost){res=await call('narrator:resume',{code:roomCode,hostToken});if(res?.ok)secret=res.secret;}
 else res=await call('room:join',{code:roomCode,name:JSON.parse(localStorage.getItem('imposterPlayer_'+roomCode)||'null')?.name||$('joinName').value,playerToken});
 if(!res?.ok)return alert(res?.error||'تعذر الرجوع للغرفة');
 room=res.room;render();
});
socket.on('room:update',r=>{if(r.code!==roomCode)return;room=r;render()});
socket.on('host:vote-update',data=>{
 if(!isHost)return;
 const names=new Map((data.players||[]).map(p=>[p.id,p.name]));
 $('ballots').innerHTML=(data.ballots||[]).map(b=>`<div class="ballot ${b.skipped?'skipped':''}"><span class="who">${ART.avatar(b.voter)}${safe(b.voter)}</span>${b.target?`<b>← ${safe(b.target)}</b>`:`<i>${b.skipped?'تم التخطي':'لم يصوّت بعد'}</i>`}</div>`).join('');
 const rows=Object.entries(data.tally||{}).sort((a,b)=>b[1]-a[1]).map(([id,n])=>`${safe(names.get(id)||'لاعب')}: ${n}`).join(' · ');
 $('voteTally').textContent=rows?'المجموع — '+rows:'';
});
socket.on('player:card',c=>{if(JSON.stringify(c)===JSON.stringify(card))return;card=c;$('envelope').classList.remove('opening','leaving');$('openCard').disabled=false;show('envelope');show('myCard',false);show('readyBtn',false);$('readyBtn').disabled=false;$('readyBtn').textContent='تم — جاهز';$('playerStatus').textContent='وصلتك بطاقة سرية. افتح الظرف عندما تكون وحدك.';});
function cardHtml(c){
 return c.role==='sv'
  ?`<small>PLAYER · SV</small><div class="art">${ART.detective}</div><small>YOUR SECRET WORD</small><strong>${safe(c.word)}</strong><p class="card-note" dir="auto">Md klma b3ida bah my3rfhach imposter</p>`
  :`<small>YOUR ROLE</small><div class="art">${ART.imposter}</div><strong>IMPOSTER</strong><div class="card-hint"><small>YOUR HINT</small><b>${safe(c.hint||'—')}</b></div><div>${c.partner?'شريكك: '+safe(c.partner):'أنت المحتال الوحيد'}</div><p class="card-note" dir="auto">atkhaba binathom wajbdlna lklma</p>`;
}
$('openCard').onclick=()=>{
 if(!card)return;const opened=card;
 $('openCard').disabled=true;$('envelope').classList.add('opening');
 setTimeout(()=>$('envelope').classList.add('leaving'),1900);
 setTimeout(()=>{
  if(card!==opened)return;
  show('envelope',false);
  $('myCard').className='secret-card '+(opened.role==='sv'?'sv-card':'imposter-card');
  $('myCard').innerHTML=cardHtml(opened);show('myCard');
  show('readyBtn',room?.phase==='reveal'&&!room.players.find(p=>p.id===playerId)?.ready);
 },2250);
};
$('readyBtn').onclick=()=>{socket.emit('player:ready');$('readyBtn').textContent='تم التأكيد ✓';$('readyBtn').disabled=true;};
$('startGame').onclick=async()=>{const res=await call('narrator:start',{code:roomCode,word:$('secretWord').value,hint:$('secretHint').value,imposters:$('imposterCount').value,seconds:$('turnSeconds').value});if(!res?.ok)alert(res?.error||'تعذر البدء');else{secret=res.secret||{word:$('secretWord').value,hint:$('secretHint').value};render();}};
$('beginWords').onclick=()=>socket.emit('narrator:words-start',{code:roomCode},res=>{if(!res?.ok)alert(res?.error||'تأكد من جاهزية الجميع')});
$('saveWord').onclick=async()=>{const res=await call('narrator:add-word',{code:roomCode,playerId:$('wordPlayer').value,word:$('playerWord').value});if(!res?.ok)return alert(res?.error||'تعذر حفظ الكلمة');$('playerWord').value='';};
$('finishWords').onclick=async()=>{const res=await call('narrator:finish-words',{code:roomCode});if(!res?.ok)alert(res?.error||'لم تكتمل الكلمات')};
$('beginVote').onclick=()=>socket.emit('narrator:vote-phase',{code:roomCode},res=>{if(!res?.ok)alert(res?.error||'لا يمكن بدء التصويت الآن')});
$('nextSpeaker').onclick=()=>send('narrator:next-speaker',{},'تعذر التخطي');
$('pauseBtn').onclick=()=>send('narrator:pause',{paused:!room.paused},'تعذر إيقاف الوقت');
$('guessRight').onclick=()=>{if(confirm('تأكيد: المحتال عرف الكلمة؟'))send('narrator:guess-verdict',{correct:true},'تعذر تسجيل القرار');};
$('guessWrong').onclick=()=>{if(confirm('تأكيد: الإجابة خاطئة ويُقصى اللاعب؟'))send('narrator:guess-verdict',{correct:false},'تعذر تسجيل القرار');};
const markChip=()=>document.querySelectorAll('[data-seconds]').forEach(b=>b.classList.toggle('on',b.dataset.seconds===$('turnSeconds').value));
document.querySelectorAll('[data-seconds]').forEach(b=>b.onclick=()=>{$('turnSeconds').value=b.dataset.seconds;markChip();});
$('turnSeconds').oninput=markChip;markChip();
$('newRound').onclick=()=>socket.emit('narrator:next-round',{code:roomCode},res=>{if(!res?.ok)alert(res?.error||'لا يمكن بدء جولة جديدة')});
$('imposterWin').onclick=()=>{if(confirm('تأكيد إعلان فوز فريق IMPOSTER؟'))socket.emit('narrator:declare-imposter-win',{code:roomCode});};
$('newGameBtn').onclick=async()=>{if(!confirm('بدء لعبة جديدة مع نفس اللاعبين وإعادة توزيع الأدوار؟'))return;const res=await call('narrator:new-game',{code:roomCode});if(!res?.ok)alert(res?.error||'تعذر بدء لعبة جديدة');else secret=null;};
$('copyInvite').onclick=async()=>{const url=location.origin+'/?room='+roomCode;try{await navigator.clipboard.writeText(url);$('copyInvite').textContent='تم نسخ الرابط ✓';}catch{prompt('انسخ رابط الدعوة:',url)}};
function render(){
 if(!room)return;
 const phase=room.phase,living=room.players.filter(p=>p.alive);
 $('phase').textContent='ROUND '+(room.round||0)+' · '+phase.toUpperCase();
 $('codeLabel').textContent='ROOM '+room.code+' · '+room.players.length+'/'+room.settings.count;
 if(isHost)renderHost(phase,living);else renderPlayer(phase);

 show('guessStage',phase==='guess');
 if(phase==='guess'){
  const name=room.players.find(p=>p.id===room.guesser)?.name||'';
  const mine=!isHost&&room.guesser===playerId;
  $('guessTitle').textContent=mine?'دورك! قل الكلمة أمام الجميع':`${name} يقول الكلمة الآن`;
  $('guessText').textContent=mine?'لا تكتب شيئاً. تحدّث، والقرار للـ Narrator.':'يقول الكلمة بصوته، والـ Narrator يقرر: يفوز أو يُقصى.';
  $('verdictWord').textContent=secret?.word||'';
 }
 show('verdictBox',isHost&&phase==='guess');

 show('publicWords',room.wordsVisible);
 if(room.wordsVisible)$('wordsList').innerHTML=room.words.map(w=>`<div class="word-row"><span class="who">${ART.avatar(w.name)}${safe(w.name)}</span><b>${safe(w.word)}</b></div>`).join('');

 show('analysisView',phase==='analysis');
 if(phase==='analysis'){
  const done=room.analysisComplete;
  $('timerText').textContent=done?'✓':clock(room.seconds);
  $('timer').style.setProperty('--p',done?0:room.seconds/room.turnSeconds);
  $('timer').classList.toggle('urgent',!done&&!room.paused&&room.seconds<=10);
  $('timer').classList.toggle('paused',!done&&room.paused);
  $('speaker').textContent=done?'انتهى التحليل':'المتحدث الآن: '+(room.players.find(p=>p.id===room.speaker)?.name||'—');
  $('turnInfo').textContent=done?'':room.paused?'الوقت متوقف':`${clock(room.turnSeconds)} لكل لاعب`;
  show('timeControls',isHost&&!done);
  $('pauseBtn').textContent=room.paused?'استئناف الوقت':'إيقاف الوقت';
 }

 const over=['ended','round-end'].includes(phase);
 show('result',over);
 if(over){
  const art=phase!=='ended'?ART.table:room.message?.includes('IMPOSTER')?ART.imposter:ART.detective;
  $('result').innerHTML=`<div class="art">${art}</div><h2>${safe(room.message||'انتهت المرحلة')}</h2>${phase==='round-end'?'<p class="muted">اللعبة مستمرة. الـ Narrator يبدأ جولة جديدة باللاعبين الباقين.</p>':''}`;
 }

 const out=room.lastElimination;
 show('eliminationReveal',!!out);
 if(out){
  const imp=out.role==='imposter';
  $('eliminationReveal').innerHTML=`<div class="art">${imp?ART.imposter:ART.detective}</div><h2>${safe(out.name)}</h2><p class="reveal-role ${imp?'danger':''}">${imp?'كان هو المحتال':'كان من فريق SV'}</p>`;
 }
}

function renderHost(phase,living){
 show('hostView');
 $('players').innerHTML=room.players.map(p=>{
  const state=!p.alive?'مُقصى':phase==='reveal'?(p.ready?'جاهز ✓':'ينتظر'):phase==='vote'?(p.voted?'صوّت ✓':p.skipped?'متخطى':'لم يصوّت'):'';
  const skip=phase==='vote'&&p.alive&&!p.voted&&!p.skipped?`<button class="secondary" data-skip="${p.id}">تخطَّ صوته</button>`:'';
  const elim=phase==='vote'&&p.alive?`<button class="primary" data-elim="${p.id}" ${votingDone()?'':'disabled'}>إقصاء</button>`:'';
  return `<div class="player-row"><span class="who">${ART.avatar(p.name)}<span>${safe(p.name)}<small>${p.online?'متصل':'غير متصل'}${state?' · '+state:''}</small></span></span><span class="row-buttons">${skip}${elim}</span></div>`;
 }).join('');
 document.querySelectorAll('[data-skip]').forEach(b=>b.onclick=()=>send('narrator:skip-vote',{playerId:b.dataset.skip},'تعذر التخطي'));
 document.querySelectorAll('[data-elim]').forEach(b=>b.onclick=()=>{if(confirm('إقصاء هذا اللاعب؟'))send('narrator:eliminate',{playerId:b.dataset.elim},'تعذر الإقصاء');});

 show('hostSetup',phase==='lobby');
 // The ballot sheet stays up after voting, until the next round starts.
 show('voteSheet',['vote','guess','round-end','ended'].includes(phase));
 $('voteHostStatus').textContent=phase!=='vote'?'':votingDone()?'اكتمل التصويت. يمكنك الإقصاء.':`صوّت ${room.votesCast} من ${room.votesRequired}${room.votesSkipped?' · متخطى '+room.votesSkipped:''}`;

 show('hostActions',['reveal','words','analysis','vote','round-end','guess'].includes(phase));
 show('beginWords',phase==='reveal');show('wordEntry',phase==='words');
 show('beginVote',phase==='analysis');$('beginVote').disabled=!room.analysisComplete;
 show('analysisStatus',phase==='analysis');$('analysisStatus').textContent=room.analysisComplete?'انتهى الجميع. يمكنك بدء التصويت.':'يُفتح التصويت بعد انتهاء الجميع.';
 show('newRound',phase==='round-end');show('imposterWin',!['ended','guess'].includes(phase));show('newGameBtn',phase==='ended');

 show('secretBox',phase!=='lobby'&&!!secret?.roles);
 if(secret?.roles)$('secretRoster').innerHTML=`<p>الكلمة: <b>${safe(secret.word)}</b> · Hint: ${safe(secret.hint)}</p>`+secret.roles.map(p=>`<div class="player-row">${safe(p.name)} — ${p.role==='imposter'?'IMPOSTER':'SV'}</div>`).join('');

 if(phase==='words'){
  $('wordPlayer').innerHTML=living.map(p=>`<option value="${p.id}">${safe(p.name)}</option>`).join('');
  $('wordPlayer').value=room.wordTurn||'';$('wordPlayer').disabled=!!room.wordTurn;
  $('wordProgress').textContent=`تم تسجيل ${room.wordProgress} من ${living.length} كلمات`;
 }
}

function renderPlayer(phase){
 show('playerView',phase!=='guess');
 const me=room.players.find(p=>p.id===playerId),living=room.players.filter(p=>p.alive);
 if(phase==='lobby'){card=null;show('envelope',false);show('myCard',false);$('playerStatus').textContent='انتظر Narrator يجهّز اللعبة.';}
 if(phase!=='reveal')show('readyBtn',false);
 show('voteBox',phase==='vote'&&!!me?.alive);
 if(phase==='vote'){
  const cast=room.votesCast+room.votesSkipped,total=room.votesRequired;
  $('voteProgressText').textContent=`${cast} / ${total}`;
  $('voteProgressFill').style.width=(total?Math.min(100,cast/total*100):0)+'%';
  $('voteStatus').textContent=me?.voted?'تسجل صوتك ✓':me?.skipped?'Narrator تخطى صوتك في هذه الجولة.':'';
  $('voteChoices').innerHTML=me?.voted||me?.skipped?'':living.filter(p=>p.id!==playerId).map(p=>`<button class="secondary vote-choice" data-vote="${p.id}">${ART.avatar(p.name)}${safe(p.name)}</button>`).join('');
  document.querySelectorAll('[data-vote]').forEach(b=>b.onclick=()=>socket.emit('player:vote',{targetId:b.dataset.vote},res=>fail(res,'تعذر التصويت')));
 }
 const status={words:'Narrator يسجل كلمات اللاعبين.',analysis:room.analysisComplete?'انتهى الجميع. انتظر التصويت.':'اقرأ الكلمات وحلّل.',vote:votingDone()?'اكتمل التصويت. انتظر قرار الـ Narrator.':'صوّت على من تشك فيه.','round-end':'انتظر أن يبدأ الـ Narrator الجولة التالية.',ended:'انتهت اللعبة.'}[phase];
 if(status)$('playerStatus').textContent=status;
}
