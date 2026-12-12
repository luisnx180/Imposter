const Module=require('module');
const fs=require('fs');const os=require('os');const path=require('path');
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'imposter-test-'));
let connectionHandler, timerFn;
class MockServer {
  constructor(){this.sockets={sockets:new Map()};MockServer.instance=this;}
  on(name,fn){if(name==='connection')connectionHandler=fn;}
  to(room){return {emit:(event,data)=>{for(const s of MockServer.instance.sockets.sockets.values())if(s.id===room||s.rooms?.has(room))s.emit(event,data);}};}
}
const express=()=>({use(){}});express.static=()=>()=>{};
const fakeHttp={createServer:()=>({listen(_p,cb){cb&&cb();}})};
const oldLoad=Module._load;
Module._load=function(req,parent,isMain){if(req==='express')return express;if(req==='socket.io')return {Server:MockServer};if(req==='http')return fakeHttp;return oldLoad.apply(this,arguments);};
const oldSetInterval=global.setInterval;global.setInterval=(fn)=>{timerFn=fn;return 1;};
require('../server.js');
Module._load=oldLoad;global.setInterval=oldSetInterval;
function socket(id){const handlers={};const s={id,data:{},out:[],rooms:new Set(),on:(e,f)=>handlers[e]=f,emit:(e,d)=>s.out.push({e,d}),join(room){s.rooms.add(room);},disconnect(){},trigger(e,d,cb){return new Promise(resolve=>{const f=handlers[e];if(!f)throw Error('missing handler '+e);const ack=r=>{cb&&cb(r);resolve(r);};const result=f(d||{},ack);if(f.length<2)resolve(result);});}};MockServer.instance.sockets.sockets.set(id,s);return s;}
(async()=>{
 const host=socket('host');connectionHandler(host);
 let created;await host.trigger('room:create',{settings:{count:4}},r=>created=r);
 if(!created?.ok)throw Error('room create failed');
 const players=[];
 for(let i=0;i<4;i++){const s=socket('p'+i);connectionHandler(s);let joined;await s.trigger('room:join',{code:created.code,name:'Player '+i},r=>joined=r);if(!joined?.ok)throw Error('join failed');players.push({s,...joined});}
 let start;await host.trigger('narrator:start',{code:created.code,word:'محيط',hint:'ماء واسع',imposters:1},r=>start=r);if(!start?.ok)throw Error('start failed');
 for(const p of players){const privateCards=p.s.out.filter(x=>x.e==='player:card');if(privateCards.length!==1)throw Error('private card was not delivered to each player');const publicUpdate=p.s.out.filter(x=>x.e==='room:update').at(-1)?.d;if(publicUpdate?.players?.some(x=>'role' in x))throw Error('role leaked in public room state');await p.s.trigger('player:ready');}
 let wordsStart;await host.trigger('narrator:words-start',{code:created.code},r=>wordsStart=r);if(!wordsStart?.ok)throw Error('words start failed');
 for(let i=0;i<4;i++){let res;await host.trigger('narrator:add-word',{code:created.code,playerId:players[i].playerId,word:'كلمة '+i},r=>res=r);if(!res?.ok)throw Error('word save failed '+i+': '+res?.error);}
 let finish;await host.trigger('narrator:finish-words',{code:created.code},r=>finish=r);if(!finish?.ok)throw Error('finish words failed');
 let roomUpdate=players[0].s.out.filter(x=>x.e==='room:update').at(-1)?.d;
 if(!roomUpdate?.wordsVisible||roomUpdate.words.length!==4)throw Error('words not revealed to all');
 const roles=start.secret.roles;const imp=roles.find(x=>x.role==='imposter');
 let first=roomUpdate.speaker;const firstRole=roles.find(x=>x.id===first)?.role;if(firstRole!=='sv')throw Error('first speaker was not SV');
 const spoken=[first];for(let i=0;i<3;i++){await host.trigger('narrator:next-speaker',{code:created.code});roomUpdate=players[0].s.out.filter(x=>x.e==='room:update').at(-1)?.d;if(roomUpdate.speaker)spoken.push(roomUpdate.speaker);}await host.trigger('narrator:next-speaker',{code:created.code});roomUpdate=players[0].s.out.filter(x=>x.e==='room:update').at(-1)?.d;if(!roomUpdate.analysisComplete||spoken.length!==4||new Set(spoken).size!==4)throw Error('analysis did not give every player one turn');
 let voteStart;await host.trigger('narrator:vote-phase',{code:created.code},r=>voteStart=r);if(!voteStart?.ok)throw Error('vote phase failed');
 roomUpdate=players[0].s.out.filter(x=>x.e==='room:update').at(-1)?.d;if(roomUpdate.votesCast!==0||roomUpdate.votesRequired!==4)throw Error('public vote progress missing');
 let early;await host.trigger('narrator:eliminate',{code:created.code,playerId:imp.id},r=>early=r);if(early?.ok)throw Error('elimination allowed before all votes');
 for(let i=0;i<4;i++){const target=players.find(p=>p.playerId===imp.id);const voter=players[i];if(voter.playerId===imp.id)continue;await voter.s.trigger('player:vote',{targetId:imp.id});}
 // the Imposter also casts a vote for any other alive player
 const impSocket=players.find(p=>p.playerId===imp.id).s;const other=players.find(p=>p.playerId!==imp.id);await impSocket.trigger('player:vote',{targetId:other.playerId});
 let elim;await host.trigger('narrator:eliminate',{code:created.code,playerId:imp.id},r=>elim=r);if(!elim?.ok)throw Error('imposter elimination failed '+elim?.error);
 const impPlayer=players.find(p=>p.playerId===imp.id);const duringGuess=impPlayer.s.out.filter(x=>x.e==='room:update').at(-1)?.d;if(duringGuess.lastElimination!==null)throw Error('Imposter identity revealed before guess resolution');let g;await host.trigger('narrator:guess-verdict',{code:created.code,correct:false},r=>g=r);if(!g?.ok)throw Error('wrong verdict failed');
 const final=impPlayer.s.out.filter(x=>x.e==='room:update').at(-1)?.d;if(final.phase!=='ended'||!final.message.includes('SV'))throw Error('SV win condition failed');if(final.lastElimination?.role!=='imposter'||final.lastElimination?.name!==imp.name)throw Error('failed-guess elimination reveal missing');
 // Second room: multiple Imposters must see each other's names, and a correct guess wins for the team.
 let created2;await host.trigger('room:create',{settings:{count:5}},r=>created2=r);if(!created2?.ok)throw Error('second room create failed');
 const players2=[];for(let i=0;i<5;i++){const s=socket('q'+i);connectionHandler(s);let joined;await s.trigger('room:join',{code:created2.code,name:'Crew '+i},r=>joined=r);if(!joined?.ok)throw Error('second room join failed');players2.push({s,...joined});}
 let start2;await host.trigger('narrator:start',{code:created2.code,word:'قمر',hint:'شيء في السماء',imposters:2},r=>start2=r);if(!start2?.ok)throw Error('second room start failed');
 const imps2=start2.secret.roles.filter(x=>x.role==='imposter');if(imps2.length!==2)throw Error('imposter count incorrect');
 for(const impRole of imps2){const pl=players2.find(x=>x.playerId===impRole.id);const c=pl.s.out.find(x=>x.e==='player:card')?.d;if(!c?.partner||!imps2.some(other=>other.id!==impRole.id&&c.partner.includes(other.name)))throw Error('Imposter partner name missing from private card');}
 for(const pl of players2)await pl.s.trigger('player:ready');let ws2;await host.trigger('narrator:words-start',{code:created2.code},r=>ws2=r);if(!ws2?.ok)throw Error('second words phase failed');
 for(let i=0;i<5;i++){let wr;await host.trigger('narrator:add-word',{code:created2.code,playerId:players2[i].playerId,word:'تلميح '+i},r=>wr=r);if(!wr?.ok)throw Error('second word save failed');}
 let fw2;await host.trigger('narrator:finish-words',{code:created2.code},r=>fw2=r);if(!fw2?.ok)throw Error('second finish words failed');for(let i=0;i<5;i++)await host.trigger('narrator:next-speaker',{code:created2.code});
 let vs2;await host.trigger('narrator:vote-phase',{code:created2.code},r=>vs2=r);if(!vs2?.ok)throw Error('second vote phase failed');
 const targetImp=imps2[0];for(const pl of players2){const target=pl.playerId===targetImp.id?players2.find(x=>x.playerId!==targetImp.id):players2.find(x=>x.playerId===targetImp.id);await pl.s.trigger('player:vote',{targetId:target.playerId});}
 let ei2;await host.trigger('narrator:eliminate',{code:created2.code,playerId:targetImp.id},r=>ei2=r);if(!ei2?.ok)throw Error('second imposter elimination failed');
 const targetSocket=players2.find(x=>x.playerId===targetImp.id).s;let cheat;await targetSocket.trigger('narrator:guess-verdict',{code:created2.code,correct:true},r=>cheat=r);if(cheat?.ok)throw Error('a player judged the guess');let correct;await host.trigger('narrator:guess-verdict',{code:created2.code,correct:true},r=>correct=r);if(!correct?.ok)throw Error('correct verdict failed');
 const teamWin=targetSocket.out.filter(x=>x.e==='room:update').at(-1)?.d;if(teamWin.phase!=='ended'||!teamWin.message.includes('IMPOSTER'))throw Error('Imposter team win condition failed');if(teamWin.lastElimination?.role!=='imposter'||teamWin.lastElimination?.name!==targetImp.name)throw Error('correct-guess reveal missing');
 // Narrator controls: turn length, pause, vote skipping, private ballots.
 const last=(s,e='room:update')=>s.out.filter(x=>x.e===e).at(-1)?.d;
 let created3;await host.trigger('room:create',{settings:{count:4}},r=>created3=r);const code=created3.code;
 const players3=[];for(let i=0;i<4;i++){const s=socket('z'+i);connectionHandler(s);let joined;await s.trigger('room:join',{code,name:'Z'+i},r=>joined=r);players3.push({s,...joined});}
 let lobbyElim;await host.trigger('narrator:eliminate',{code,playerId:players3[0].playerId},r=>lobbyElim=r);if(lobbyElim?.ok)throw Error('elimination allowed in lobby');
 let bad;await players3[0].s.trigger('room:join',{code:123},r=>bad=r);if(bad?.ok!==false)throw Error('malformed request not rejected');
 let start3;await host.trigger('narrator:start',{code,word:'البحر',hint:'ماء',imposters:1,seconds:90},r=>start3=r);
 for(const p of players3)await p.s.trigger('player:ready');await host.trigger('narrator:words-start',{code});
 for(const p of players3)await host.trigger('narrator:add-word',{code,playerId:p.playerId,word:'x'});
 await host.trigger('narrator:finish-words',{code});if(last(host).seconds!==90)throw Error('turn length ignored');
 await host.trigger('narrator:pause',{code,paused:true});timerFn();if(last(host).seconds!==90||!last(host).paused)throw Error('pause ignored');
 await host.trigger('narrator:pause',{code,paused:false});timerFn();if(last(host).seconds!==89)throw Error('resume failed');
 await host.trigger('narrator:pause',{code,paused:true});await host.trigger('narrator:next-speaker',{code});if(last(host).paused||last(host).seconds!==90)throw Error('skip did not restart the clock');
 for(let i=0;i<3;i++)await host.trigger('narrator:next-speaker',{code});
 await host.trigger('narrator:vote-phase',{code});
 const imp3=players3.find(p=>p.playerId===start3.secret.roles.find(x=>x.role==='imposter').id);
 const civ=players3.filter(p=>p!==imp3);
 for(const p of [civ[1],civ[2],imp3])await p.s.trigger('player:vote',{targetId:p===imp3?civ[1].playerId:imp3.playerId});
 let blocked;await host.trigger('narrator:eliminate',{code,playerId:civ[1].playerId},r=>blocked=r);if(blocked?.ok)throw Error('missing vote did not block');
 let skip;await host.trigger('narrator:skip-vote',{code,playerId:civ[0].playerId},r=>skip=r);if(!skip?.ok)throw Error('skip failed');
 let late;await civ[0].s.trigger('player:vote',{targetId:imp3.playerId},r=>late=r);if(late?.ok)throw Error('skipped player still voted');
 const sheet=last(host,'host:vote-update').ballots;if(sheet.length!==4||!sheet.some(b=>b.skipped)||!sheet.some(b=>b.voter===imp3.room.players.find(x=>x.id===imp3.playerId).name&&b.target))throw Error('ballot sheet incomplete');
 if(players3.some(p=>p.s.out.some(x=>x.e==='host:vote-update')))throw Error('ballots leaked to players');
 let allowed;await host.trigger('narrator:eliminate',{code,playerId:civ[1].playerId},r=>allowed=r);if(!allowed?.ok)throw Error('elimination after skip failed');
 console.log('SMOKE TEST PASSED');
 process.exit(0);
})().catch(e=>{console.error(e.stack||e);process.exit(1);});
