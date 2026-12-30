// node --test tests/game.test.cjs
// 运行页面中的实际游戏逻辑。只替换时钟、浏览器界面和中继，不依赖服务器或 npm 包。
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const html=readFileSync(join(__dirname,'..','index.html'),'utf8');
const source=html.slice(html.indexOf('<script>')+8,html.indexOf('try{init()}'));
const program=new vm.Script(source,{filename:'index.html'});

function client(send=()=>{}){
  let now=0,seed=3331;
  const noop=()=>{},element={getContext:noop,style:{},addEventListener:noop,
    classList:{toggle:noop,add:noop,remove:noop}};
  const math=Object.create(Math);
  math.random=()=>((seed=Math.imul(1664525,seed)+1013904223|0)>>>0)/4294967296;
  const env=vm.createContext({send,Math:math,performance:{now:()=>now},location:{origin:'http://localhost'},
    document:{getElementById:()=>element,querySelector:()=>element,addEventListener:noop,body:element},
    navigator:{maxTouchPoints:0},localStorage:{getItem:noop,setItem:noop},setInterval:noop,addEventListener:noop,
    clearTimeout:noop,setTimeout:noop,innerWidth:1280,innerHeight:720});
  env.window=env;
  program.runInContext(env);
  const run=code=>vm.runInContext(code,env);
  run(`
    _76();P.sound=false;lanMode='rooms';_1o={readyState:1,bufferedAmount:0,send};
    const fishData={id:0,role:'fish',kit:[0,0,0],name:'A'},guardData={id:1,role:'guard',kit:[0,0,0],name:'B'};
    room={list:[fishData,guardData]};
    function begin(){
      host=true;me=0;enterGame(makeGame(room.list));
      const [fish,guard]=game.players;
      Object.assign(fish,{x:668,z:-573,yaw:0});
      Object.assign(guard,{x:650,z:-573,yaw:π/2});
      return {fish,guard}
    }
    function frame(now,input){
      keys=input;
      if(input.jump)_2h=true;
      if(input.cut)_1r=true;
      if(input.action)action=true;
      if(input.skill)skill=true;
      if(input.stance)stanceTap=input.stance;
      simulate(now);advancePresentation(now);
      return {...localPlayer()}
    }
  `);
  return {run,at:t=>now=t,receive:run('(id,text)=>receive(id,JSON.parse(text))'),frame:run('frame')};
}

function pair(delay,jitter,fishGuest=false){
  let time=0,seq=41,queue=[],last=[0,0],connected=true;
  function schedule(id,s){
    if(!connected)return;
    seq=(Math.imul(seq,1664525)+1013904223)>>>0;
    const t=time+delay+jitter*(2*seq/4294967296-1);
    last[id]=time?Math.max(t,last[id]):0;
    queue.push([last[id],id,s])
  }
  const host=client(s=>schedule(0,s)),guest=client(s=>schedule(1,s));
  guest.run('host=false;me=1');
  if(fishGuest){
    for(const peer of [host,guest])peer.run('room.list=[{...guardData,id:0},{...fishData,id:1}]');
    host.run("host=true;me=0;enterGame(makeGame(room.list));const [guard,fish]=game.players;_9v('start')")
  }else host.run("const {fish,guard}=begin();_9v('start')");
  function step(now,input={}){
    time=now;host.at(now);guest.at(now);
    const pending=queue;queue=[];
    for(const [t,id,s] of pending){
      if(t<=time+.001)(id?host:guest).receive(id,s);else queue.push([t,id,s])
    }
    host.frame(now,{});
    return guest.frame(now,input)
  }
  function disconnect(){connected=false;queue=[]}
  function resume(){
    connected=true;
    guest.run('resetPrediction()');
    host.run("const player=game.players[1];_3y.delete(player);_6r.delete(player);sendNet({t:'state',to:1,g:snapshotFor(player)})")
  }
  return {host,guest,step,disconnect,resume}
}

for(const hz of [30,60,120]){
  test('加入者移动、急停和反向与房主收敛，模拟 180 ms 往返延迟和单向 ±42 ms 抖动，'+hz+' Hz',()=>{
    const {host,guest,step}=pair(90,42);
    const path=[];
    for(let j=0;j<7*hz;j++){
      const t=j/hz;
      const p=step(t*1000,{KeyW:t>=.5&&t<2.5||t>=3.5&&t<4.5,KeyS:t>=4.5&&t<5.5});
      path.push(p.x)
    }
    assert(path[hz/2]>650,'移动不等待回包');
    const speeds=path.slice(hz,hz*2).map((x,i)=>(x-path[hz+i-1])*hz);
    assert(Math.max(...speeds.map(v=>Math.abs(v-5.18)))<.16,'匀速时不能随心跳包反复拉扯');
    const maxStep=Math.max(...path.slice(1).map((x,i)=>Math.abs(x-path[i])));
    assert(maxStep<8/hz,'单帧跳变过大 '+maxStep);
    assert(Math.abs(path.at(-1)-host.run('guard.x'))<.01);
    assert(guest.run('prediction.history.length<=90&&prediction.sent.size<=96'))
  })
}

test('跳跃、姿态、抓捕和无人机起降先在本机响应，回包不会重播按键',()=>{
  const {host,guest,step}=pair(135,48);
  const inputs={30:{jump:true},90:{stance:2},145:{stance:2},190:{action:true},250:{skill:true},382:{skill:true}};
  for(let j=0;j<430;j++){
    const p=step(j*1000/60,inputs[j]);
    if(j===30)assert(p.leap>0&&host.run('!guard.leap'));
    if(j>=90&&j<145)assert.equal(p.stance,2);
    if(j>=145&&j<190)assert.equal(p.stance,0);
    if(j===190)assert(p.gripAnim>0&&host.run('!guard.gripAnim'));
    if(j>=250&&j<382)assert(p.drone,'无人机在第 '+j+' 帧意外消失');
    if(j>=382)assert(!p.drone)
  }
  assert(host.run('!guard.drone&&guard.cd>55&&guard.cd<60'));
  assert(guest.run('!localPlayer().drone'))
});

test('预测复用障碍碰撞，沿墙移动，体力和背包不会提前结算',()=>{
  const c=client();
  const result=c.run(`
    const {guard,fish}=begin();
    _4c({x:652,z:-573,hx:.2,hz:3,top:100});
    const p=copyMotion(guard),i={..._75(),x:1,yaw:π/2,sprint:true};
    for(let j=0;j<45;j++)_8f(p,i,STEP,true);
    const before=p.x;i.x=.6;i.z=.8;
    for(let j=0;j<12;j++)_8f(p,i,STEP,true);
    game.drops=[{id:1,x:p.x,z:p.z,fish:{t:1,f:3,v:95,w:2}}];
    _8f(p,{..._75(),pickup:true},STEP,true);
    [before,p.x,p.z,p.stam,guard.stam,guard.x,game.drops.length,guard.rate]
  `);
  assert(result[0]>651&&result[0]<651.5&&result[1]<651.5);
  assert(result[2]>-572.5&&result[3]<100);
  assert.equal(result[4],100);assert.equal(result[5],650);
  assert.equal(result[6],1);assert.equal(result[7],0)
});

test('低空、超距、树冠和屋顶会阻挡标记，起飞后只记录一次坐标，返航后满 60 秒删除',()=>{
  const {run}=client();
  run(`
    const {fish,guard}=begin();_cl(guard);
    const d=guard.drone,base=heightAt(d.x,d.z);
    const tryPin=()=>markFromDrone(guard,{drop:0})
  `);
  assert(run('tryPin();!guard.pins'));
  assert(run('d.y=base+8;inCanopy(d.x,d.y,d.z)&&!droneVisible(d,fish)'));
  assert(run('d.y=base+12;fish.x=698;tryPin();!guard.pins'));
  assert(run(`const hut=shelters.find(o=>o.kind===2);const above={...hut,y:hut.y+12};
    !droneVisible(above,{...fish,x:hut.x,z:hut.z})`));
  assert(run('fish.x=668;game.t=5;tryPin();guard.pins.length===1&&guard.pins[0].until===65'));
  assert(run('fish.x=669;game.t+=.1;tryPin();guard.pins.length===1&&guard.pins[0].x===668'));
  assert(run(`const stateFor=p=>JSON.stringify(packView({to:p.id,g:snapshotFor(p)}));
    stateFor(guard).includes('"until":65')&&!stateFor(fish).includes('"until":65')`));
  assert(run(`_cl(guard);game.t=64.999;_8f(guard,_75(),STEP);
    !guard.drone&&activePins(guard).length===1&&guard.pins[0].z===-573`));
  assert(run('game.t=65;_8f(guard,_75(),STEP);!guard.pins.length&&!activePins(guard).length'))
});

test('远端姿态走最短转角，遮挡、乱序帧和过期局号不泄露或回滚坐标',()=>{
  const packets=[],host=client(s=>packets.push(s)),guest=client();
  guest.run('host=false;me=1');
  host.run("const {fish,guard}=begin();_9v('start')");
  guest.receive(0,packets[0]);
  host.run(`game.t=.1;fish.yaw=π-.07;fish.moving=true;_9v();
    game.t=.15;fish.yaw=-π+.07;fish.x+=.2;_9v()`);
  guest.receive(0,packets[1]);guest.receive(0,packets[2]);
  assert(guest.run('network.playhead=.125;smoothNow=125;abs(viewPose(game.players[0]).yaw)>3'));
  guest.receive(0,packets[1]);
  assert(guest.run('game.t===.15'));
  host.run(`game.t=1.7;fish.x=850;_9v()`);
  guest.receive(0,packets[3]);
  assert(guest.run('game.players[0].occluded&&viewPose(game.players[0]).x===undefined'));
  const old=JSON.parse(packets[0]);old.t='state';old.g.rid++;old.g.t=99;
  guest.receive(0,JSON.stringify(old));
  host.run('game.t=1.8;guard.stam=74;guard.moving=true;_9v()');
  guest.receive(0,packets[4]);
  assert(guest.run('game.t===1.8&&selfPlayer().stam===74'))
});

test('暴露后脱身只奖励一次，站立撤离会发出信号，蹲下进入不会',()=>{
  const {run}=client();
  run('const {fish,guard}=begin();fish.stam=10;fish.pursued=true;updatePursuit(fish,STEP)');
  assert(run('fish.threat===1'));
  run('fish.pursued=false;fish.sneak=true;fish.cover=1;for(let k=0;k<120;k++)updatePursuit(fish,STEP)');
  assert(run('fish.stam===35&&!fish.evading'));
  run('fish.pursued=true;updatePursuit(fish,STEP);fish.pursued=false;updatePursuit(fish,3)');
  assert(run('fish.stam===35'));
  assert(run('fish.bag=[{t:1}];fish.stance=1;exitSignal(fish);!fish.nextSignal'));
  assert(run("fish.stance=0;exitSignal(fish);game.events.some(e=>e.k==='evac'&&e.id===fish.id)"))
});

test('抛竿、咬口、拉锯、起鱼与剪线可完整运行，预演不会产生结算',()=>{
  const {run}=client();
  run(`host=true;me=0;const fish=makeGame([fishData],true,true).players[0];enterGame(game);
    const i={..._75(),act:true,yaw:fish.yaw};
    const clone=copyMotion(fish);_8f(clone,i,STEP,true)`);
  assert(run("clone.phase==='charge'&&!fish.phase&&!game.events.length"));
  assert(run(`_8f(fish,i,STEP);_8f(fish,{...i,act:false,cut:true},STEP);!fish.phase`));
  run(`_8f(fish,i,STEP);
    const phases=new Set();
    for(let j=0;j<2300&&fish.phase;j++){
      phases.add(fish.phase);
      game.t+=STEP;_8f(fish,{...i,act:fish.phase==='bite'&&fish.t0>.33},STEP)
    }`);
  for(const phase of ['charge','swing','flight','retrieve','tap','bite','reel','land']){
    assert(run("phases.has('"+phase+"')"),phase)
  }
  assert(run("fish.bag.length===1&&fish.landed===1&&game.events.filter(e=>e.k==='fish').length===1"))
});

test('钓手作客时抛竿和剪线即时响应，起鱼只结算一次',()=>{
  const {host,guest,step}=pair(95,35,true);
  const phases=new Set();
  let hooked=false,landed=false;
  for(let j=0;j<2400;j++){
    const bite=!hooked&&guest.run("selfPlayer()?.phase==='bite'&&selfPlayer().t0>.15");
    const p=step(j*1000/60,{action:j===30||j===100||bite,cut:j===45});
    if(j===30||j===100)assert.equal(p.phase,'charge');
    if(j===30)assert(host.run('!fish.phase'));
    if(j>=45&&j<100)assert(!p.phase);
    if(j>=100)phases.add(p.phase);
    if(bite)hooked=true;
    if(!p.phase&&p.landed===1){landed=true;break}
  }
  for(const phase of ['charge','swing','flight','retrieve','tap','bite','reel','land'])assert(phases.has(phase),phase);
  assert(hooked&&landed);
  assert(host.run('fish.landed===1&&fish.bag.length===1&&fish.casts===1'));
  assert(guest.run('selfPlayer().bag.length===1&&localPlayer().bag.length===1'))
});

test('断流后停止推算，重连丢弃旧动作并在全量帧后恢复移动',()=>{
  const {host,guest,step,disconnect,resume}=pair(85,16);
  let stopped;
  for(let j=0;j<360;j++){
    if(j===75)disconnect();
    if(j===210)resume();
    const p=step(j*1000/60,{KeyW:j>=20&&j<210,KeyS:j>=265&&j<300,skill:j===180});
    if(j===140)stopped=p.x;
    if(j===205)assert(Math.abs(p.x-stopped)<.005,'不能一直向前推算');
    if(j===260)assert(Math.abs(p.x-host.run('guard.x'))<.02);
    if(j===330)assert(p.x<stopped-1);
  }
  assert(guest.run('!localPlayer().drone&&localPlayer().cd===0'));
  assert(host.run('!guard.drone&&guard.cd===0'));
  assert(Math.abs(host.run('guard.x')-guest.run('localPlayer().x'))<.02)
});

test('直连回包比 60 Hz 物理步更快时，半帧内的姿态和起飞不会切换两次',()=>{
  for(const input of [{stance:1},{skill:true}]){
    const out=[],host=client(s=>out.push(s)),guest=client(s=>host.receive(1,s));
    guest.run('host=false;me=1');
    host.run("const {fish,guard}=begin();_9v('start')");
    guest.receive(0,out.shift());
    for(let j=1;j<=5;j++)guest.frame(j*1000/60,{});
    const predicted=guest.frame(89,input);
    host.at(91);host.frame(91,{});
    guest.at(92);guest.receive(0,out.pop());
    const next=guest.frame(100,{});
    if(input.skill)assert(predicted.drone&&next.drone&&host.run('!!guard.drone'));
    else assert(predicted.stance===1&&next.stance===1&&host.run('guard.stance===1'))
  }
});

test('抓捕只补偿最近看到的目标，距离过远、隔墙和窗口外都不能命中',()=>{
  const {run}=client();
  run(`const {fish,guard}=begin();fish.x=651.8;game.t=1;_cq();
    fish.x=652.48;game.t=1.2;_cq();const canGrab=()=>_cm(guard,fish,{seenAt:1})`);
  assert(run('canGrab()'));
  assert(run('fish.x=654;!canGrab()'));
  assert(run('fish.x=652.48;game.t=1.4;!canGrab()'));
  assert(run('game.t=1.2;_4c({x:651,z:-573,hx:.18,hz:2,top:100});!canGrab()'))
});

test('六人房间中丢失部分增量帧后各自收敛，非连续玩家编号不串包',()=>{
  const ids=[0,7,13,21,34,55],guests=new Map();
  let packets=0,dropped=0;
  const host=client(data=>{
    const d=JSON.parse(data);
    if(d.w&&++packets%4===1){dropped++;return}
    guests.get(d.to).receive(0,data)
  });
  const setup='room.list='+JSON.stringify(ids.map((id,i)=>({id,role:i%2?'guard':'fish',kit:[0,0,0],name:'P'+i})));
  for(const id of ids.slice(1)){
    const guest=client(data=>host.receive(id,data));
    guest.run(setup+';host=false;me='+id);
    guests.set(id,guest)
  }
  host.run(setup+`;host=true;me=0;enterGame(makeGame(room.list));
    game.players.forEach((p,i)=>Object.assign(p,{x:650+3*i,z:-573,yaw:π/2}));
    game.players[1].pins=[{slot:0,x:650,z:-573,until:60}];
    _9v('start')`);
  for(let j=0;j<250;j++){
    const now=j*1000/60;
    host.at(now);
    for(const [id,guest] of guests){
      guest.at(now);
      guest.frame(now,{KeyW:j>id&&j<132,stance:j===75?1:0})
    }
    host.frame(now,{})
  }
  assert(dropped>35);
  for(const [id,guest] of guests){
    const p=guest.run('localPlayer()');
    const authoritative=host.run('game.players.find(p=>p.id==='+id+')');
    assert.equal(p.id,id);
    assert.equal(p.stance,1);
    assert(Math.hypot(p.x-authoritative.x,p.z-authoritative.z)<.01);
    assert.equal(p.pins?.length||0,id===7?1:0);
    assert(guest.run('game.players.every(p=>p.id===me||!p.pins&&!p.ack)'));
    assert(guest.run('game.t>3.7&&prediction.history.length<=90&&remoteFrames.size===5'))
  }
});

test('镜头随姿态平滑下降、稳定模式不点头，返航恢复原视角并保留视野设置',()=>{
  const {run}=client();
  run(`
    const {guard}=begin();me=guard.id;
    _b.width=1280;_b.height=720;
    P.fov=76;P.steadyView=true;
    look=guard.yaw;pitch=-.26;realDt=STEP;eyeLevel=heightAt(guard.x,guard.z);resetCamera();
    function nextCamera(){
      frameId++;time+=STEP;
      return playerCamera(guard)
    }
    const start=nextCamera(),ground=eyeLevel;
    const positions=[start.pos[1]];
    guard.moving=true;
    for(let k=0;k<72;k++){
      guard.step+=.17;
      positions.push(nextCamera().pos[1])
    }
    const stanceInput={..._75(),yaw:guard.yaw};
    for(let k=0;k<85;k++){
      _8f(guard,{...stanceInput,stance:k===0?2:-1},STEP);positions.push(nextCamera().pos[1])
    }
  `);
  assert(run('abs(start.h-Math.tan(38*π/180))<1e-6'));
  assert(run('positions.slice(0,73).every(y=>abs(y-positions[0])<.001)'));
  assert(run('positions.every((y,i)=>!i||abs(y-positions[i-1])<.18)'));
  assert(run('abs(positions.at(-1)-ground-.424)<.01'));
  assert(run(`_cl(guard);nextCamera();look=-.94;pitch=-1.4;_cl(guard);const returnedView=nextCamera();
    abs(look-π/2)<.0001&&abs(pitch+.26)<.0001&&abs(returnedView.h-start.h)<.0001`))
});

test('第三人称动作连续混合，手动抛投支持按住、松开和剪线',()=>{
  const {run}=client();
  run(`host=true;me=0;const player=makeGame([{...fishData,simple:false}],true,true).players[0];enterGame(game);
    const input={..._75(),yaw:player.yaw,act:true,hold:true};const pose=animationPose(player);
    const simulatePose=i=>{_8f(player,i,STEP);game.t+=STEP;time+=STEP;frameId++;return animationPose(player)};
    const first=simulatePose(input).cast;`);
  assert(run("first>0&&first<.3&&player.phase==='charge'"));
  assert(run(`input.act=false;for(let j=0;j<31;j++)simulatePose(input);
    player.phase==='charge'&&pose.cast>.99&&pose.rise>1.5`));
  assert(run(`input.hold=false;simulatePose(input);player.phase==='swing'&&pose.rise>1`));
  assert(run(`for(let j=0;j<18;j++)simulatePose(input);
    player.phase==='flight'&&Number.isFinite(pose.float[1])&&pose.rise<.42`));
  assert(run(`input.cut=true;simulatePose(input);!player.phase&&pose.cast>.7&&pose.cast<1`));
  assert(run(`input.cut=false;for(let j=0;j<40;j++)simulatePose(input);pose.cast<.001`))
});
