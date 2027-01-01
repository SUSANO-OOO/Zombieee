import {bossDefinitionForEnemyKind} from '../app/bossFoundation.js';
import {recordV177JointBodyShift} from '../app/v177JointActorHistory.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {MANUAL_ABILITY_REGISTRY as definitions,createManualAbilityRuntime,beginManualAbility,advanceManualAbility,manualAbilityCheckpointCooldown} from '../app/manualAbilities.js';
import {queueV105FistWave,resolveV105FistWavePaint,advanceV105FistWaves,v105FistWaveSnapshot} from '../app/v105PaisenFistWave.js';
import {startV105AbilityName,updateV105AbilityNames,v105AbilityNameSnapshot,v105AbilityNamePainted,layoutV105AbilityNames,v105EnemyAbilityName,drawV105AbilityNames} from '../app/v105AbilityNames.js';
import {V177_JOINT_ATLASES as atlases,v177JointPose,v105BipedFootPlan,v177CaptureJointPose,drawV177JointPose} from '../app/v177JointPresentation.js';
import {v105CurrentAbilitySample,v105AbilityFacing} from '../app/v105CurrentAbilityPose.js';
import {V105_GROUND_STRIKES} from '../app/v105GroundStrikeData.js';
import {STATION_ENEMY_TUNING} from '../app/stationEnemyMechanics.js';
import {V090_INFECTED_DEFINITIONS} from '../app/v090Infected.js';
const definition=definitions.brawler;
function caster(){return {id:1,kind:'brawler',side:'human',hp:100,combatReady:true,x:100,y:300,
  manualAbility:beginManualAbility(createManualAbilityRuntime('brawler'),{targetId:9,x:240,y:300,direction:1}).runtime};}
const victim=()=>({id:9,side:'zombie',hp:1000,combatReady:true,bodyRadius:16,x:240,y:300});

test('the hospital objective keeps a running enemy warning out of the top right as the panel grows',()=>{
  const row={name:'後方侵入',headX:594,headY:94,owner:{y:160}};
  const options={width:844,height:390,fontSize:22,measure:text=>text.length*22};
  const [free]=layoutV105AbilityNames([row],options);
  const panel={x:591,y:57,width:236,height:40};
  const overlaps=label=>label.x+label.width/2>panel.x&&label.x-label.width/2<panel.x+panel.width
    &&label.y+label.height/2>panel.y&&label.y-label.height/2<panel.y+panel.height;
  assert.ok(overlaps(free));
  let lastPaint=free;
  for(const height of [40,57]){
    panel.height=height;
    [lastPaint]=layoutV105AbilityNames([{...row,lastPaint}],{...options,obstacles:[panel]});
    assert.equal(overlaps(lastPaint),false);
    assert.equal(lastPaint.name,row.name);
  }
});

test('ability names read display geometry only while a live label is actually painted',()=>{
  const owner=caster(),world={time:1,fighters:[owner]},paint=[];let geometryReads=0;
  const ctx={save(){},restore(){},measureText:text=>({width:text.length*20}),fillText(text,x,y){paint.push({text,x,y,font:this.font,alpha:this.globalAlpha});}};
  const options={width:844,height:340,headY:f=>f.y-10,get cssScale(){geometryReads++;return .4;}};
  assert.deepEqual(drawV105AbilityNames(ctx,world,options),[]);assert.equal(geometryReads,0);
  assert.equal(startV105AbilityName(world,owner,{name:definition.displayName,activationId:1}),true);
  assert.equal(v105AbilityNamePainted(world,owner.id,definition.displayName),false);
  world.time=1.1;
  const placed=drawV105AbilityNames(ctx,world,options);assert.equal(geometryReads,1);assert.equal(placed.length,1);
  assert.equal(v105AbilityNamePainted(world,owner.id,definition.displayName),true);
  assert.equal(v105AbilityNamePainted(world,owner.id,'別の技'),false);
  assert.equal(v105AbilityNamePainted(world,owner.id+1,definition.displayName),false);
  world.time+=.01;
  assert.equal(v105AbilityNamePainted(world,owner.id,definition.displayName),false);
  assert.equal(paint.length,1);assert.equal(paint[0].text,definition.displayName);assert.equal(paint[0].font,'700 32px "Noto Sans JP",sans-serif');
  assert.equal(placed[0].ownerId,owner.id);assert.equal(paint[0].alpha,1);
  world.time=3;assert.deepEqual(drawV105AbilityNames(ctx,world,options),[]);assert.equal(geometryReads,1);
  world.over=true;assert.deepEqual(drawV105AbilityNames(ctx,world,options),[]);assert.equal(geometryReads,1);
});

test('Paisen replaces the five timed hits with one real release and retains total cast/cooldown/damage/range budget',()=>{
  const owner=caster(),result=advanceManualAbility(owner.manualAbility,.26);
  assert.deepEqual(result.events.map(e=>e.type),['fist-wave-release']);
  assert.equal(result.runtime.phase,'recovery');assert.equal(result.runtime.sequentialBrawler,false);
  assert.equal(definition.impactDamage,56*5);assert.equal(definition.hitCount,1);
  assert.equal(definition.range,150);assert.equal(definition.cooldownSeconds,12);
  assert.equal(definition.windupSeconds+definition.recoverySeconds,.78);
  assert.equal(manualAbilityCheckpointCooldown(advanceManualAbility(owner.manualAbility,.4).runtime),12.38);
  assert.deepEqual(advanceManualAbility(result.runtime,100).events,[]);
});
test('only the current activation painted fist launches; flight hits once on actual swept contact, never on release',()=>{
  const owner=caster(),target=victim(),world={time:.26,fighters:[owner,target]},step=advanceManualAbility(owner.manualAbility,.26);
  owner.manualAbility=step.runtime;
  assert.equal(queueV105FistWave(world,owner,step.events[0],definition),true);
  assert.equal(queueV105FistWave(world,owner,step.events[0],definition),false);
  assert.deepEqual(advanceV105FistWaves(world,world.fighters),[]);assert.equal(target.hp,1000);
  assert.equal(resolveV105FistWavePaint(world,owner,{x:145,y:268},{activationId:0,paintedAt:.26}),false);
  assert.equal(resolveV105FistWavePaint(world,owner,{x:145,y:268},{activationId:1,paintedAt:.25}),false);
  assert.equal(resolveV105FistWavePaint(world,owner,{x:145,y:268},{activationId:1,paintedAt:.26,sourceAtlas:atlases.brawler.path}),true);
  world.time=.28;assert.deepEqual(advanceV105FistWaves(world,world.fighters).map(e=>e.type),['launch']);
  assert.equal(target.hp,1000);world.time=.46;
  const contacts=advanceV105FistWaves(world,world.fighters);assert.equal(contacts.length,1);
  assert.equal(contacts[0].type,'contact');assert.equal(contacts[0].target,target);assert.equal(contacts[0].damage,280);
  assert.ok(contacts[0].x>145&&contacts[0].x<240);assert.deepEqual(advanceV105FistWaves(world,world.fighters),[]);
  assert.equal(v105FistWaveSnapshot(world).receipts.filter(r=>r.type==='contact').length,1);
});
test('fist wave can miss, strike an intervening enemy, and cancels an unpainted interrupted release',()=>{
  for(const mode of ['miss','intervening','interrupt']){
    const owner=caster(),target=victim(),step=advanceManualAbility(owner.manualAbility,.26);owner.manualAbility=step.runtime;
    const block={...victim(),id:10,x:190},world={time:.26,fighters:[owner,mode==='intervening'?block:target]};
    queueV105FistWave(world,owner,step.events[0],definition);
    if(mode==='interrupt'){
      owner.stunned=.2;advanceV105FistWaves(world,world.fighters);
      assert.equal(v105FistWaveSnapshot(world).pending,0);continue;
    }
    resolveV105FistWavePaint(world,owner,{x:145,y:268},{activationId:1,paintedAt:.26,sourceAtlas:atlases.brawler.path});
    if(mode==='miss')target.y+=90;
    world.time=.9;const events=advanceV105FistWaves(world,world.fighters);
    assert.equal(events.filter(e=>e.type==='contact').length,mode==='miss'?0:1);
    if(mode==='intervening')assert.equal(events.find(e=>e.type==='contact').target,block);
    else assert.equal(v105FistWaveSnapshot(world).receipts.at(-1).type,'miss');
  }
});
test('area-effect fighter copies retain the pending fist, following label, and a distinct next enemy activation',()=>{
  const owner=caster(),target=victim(),world={time:.26,fighters:[owner,target]};
  startV105AbilityName(world,owner,{name:definition.displayName,activationId:1});
  const step=advanceManualAbility(owner.manualAbility,.26);owner.manualAbility=step.runtime;
  queueV105FistWave(world,owner,step.events[0],definition);
  world.fighters=world.fighters.map(f=>({...f,x:f.x+1}));
  const current=world.fighters[0];updateV105AbilityNames(world);
  assert.equal(v105AbilityNameSnapshot(world).active[0].ownerX,101);
  assert.equal(resolveV105FistWavePaint(world,current,{x:146,y:268},{activationId:1,paintedAt:.26,sourceAtlas:atlases.brawler.path}),true);
  world.time=.5;assert.equal(advanceV105FistWaves(world,world.fighters).find(e=>e.type==='contact').target,world.fighters[1]);
  const enemy={...victim(),kind:'grappler',stationAbility:{phase:'windup'}};world.fighters=[enemy];
  assert.equal(startV105AbilityName(world,enemy,{name:v105EnemyAbilityName(enemy.kind,{station:STATION_ENEMY_TUNING}),source:'enemy'}),true);
  world.fighters=[{...enemy}];world.time+=.5;updateV105AbilityNames(world);
  assert.equal(startV105AbilityName(world,world.fighters[0],{name:v105EnemyAbilityName(enemy.kind,{station:STATION_ENEMY_TUNING}),source:'enemy'}),true);
  const starts=v105AbilityNameSnapshot(world).starts.filter(r=>r.source==='enemy');
  assert.deepEqual(starts.map(r=>r.activationId),[1,2]);
});
test('actual starts own one Japanese label; phases/hits do not re-register, and death/end/reload remove presentation',()=>{
  const owner=caster(),world={time:1,fighters:[owner]};
  assert.equal(startV105AbilityName(world,owner,{name:definition.displayName,activationId:0}),false);
  assert.equal(startV105AbilityName(world,owner,{name:definition.displayName,activationId:1}),true);
  assert.equal(startV105AbilityName(world,owner,{name:definition.displayName,activationId:1}),false);
  owner.manualAbility=advanceManualAbility(owner.manualAbility,.26).runtime;world.time=1.5;owner.x+=30;
  updateV105AbilityNames(world);assert.equal(v105AbilityNameSnapshot(world).active[0].ownerX,130);
  assert.equal(v105AbilityNameSnapshot(world).starts.length,1);
  owner.hp=0;updateV105AbilityNames(world);assert.equal(v105AbilityNameSnapshot(world).active.length,0);
  assert.equal(v105AbilityNameSnapshot({...world}).active.length,0);
  owner.hp=100;owner.manualAbility={...owner.manualAbility,phase:'windup',activationId:2};
  startV105AbilityName(world,owner,{name:definition.displayName,activationId:2});world.over=true;
  updateV105AbilityNames(world);assert.equal(v105AbilityNameSnapshot(world).active.length,0);
  for(const kind of ['grappler','ooze','sprinter',...Object.keys(V090_INFECTED_DEFINITIONS),'takuya','gate-eater','kurome','mother','ooguchi','gairen','futago','mugarian-president-mutated','takuya-omega'])assert.ok(v105EnemyAbilityName(kind,{boss:bossDefinitionForEnemyKind(kind),infected:V090_INFECTED_DEFINITIONS[kind],station:STATION_ENEMY_TUNING}),kind);
});
test('simultaneous ability names stay inside the mobile battle and remain distinct',()=>{
  const rows=Array.from({length:8},(_,i)=>({ownerId:i,name:i%2?'Ω大剣薙ぎ払い':'気合拳波',headX:i<4?8:835,headY:130+i%4*4}));
  const layout=layoutV105AbilityNames(rows,{width:844,height:340,fontSize:26,measure:text=>text.length*26});
  for(const row of layout){assert.ok(row.x-row.width/2>=0);assert.ok(row.x+row.width/2<=844);assert.ok(row.y-row.height/2>=0);assert.ok(row.y+row.height/2<=340);}
  for(let i=0;i<layout.length;i++)for(let j=i+1;j<layout.length;j++){
    const a=layout[i],b=layout[j];assert.ok(Math.abs(a.x-b.x)>=(a.width+b.width)/2||Math.abs(a.y-b.y)>=(a.height+b.height)/2,JSON.stringify({a,b}));
  }
});

test('ability names avoid top controls, boss advice and bottom cards while following their owners',()=>{
  const obstacles=[{x:0,y:0,width:960,height:56},{x:0,y:420,width:960,height:120},{x:300,y:60,width:360,height:35}];
  const rows=Array.from({length:8},(_,i)=>({ownerId:i,name:i%2?'Ω大剣薙ぎ払い':'気合拳波',headX:i<4?90:850,headY:30+i%4*8}));
  const layout=layoutV105AbilityNames(rows,{width:960,height:540,fontSize:26,measure:t=>t.length*26,obstacles});
  assert.equal(layout.length,rows.length);
  for(const a of layout){
    assert.equal(a.name,rows[a.ownerId].name);
    for(const b of obstacles)assert.ok(a.x+a.width/2<=b.x||a.x-a.width/2>=b.x+b.width||a.y+a.height/2<=b.y||a.y-a.height/2>=b.y+b.height,JSON.stringify({a,b}));
  }
  for(let i=0;i<layout.length;i++)for(let j=i+1;j<layout.length;j++){
    const a=layout[i],b=layout[j];assert.ok(Math.abs(a.x-b.x)>=(a.width+b.width)/2||Math.abs(a.y-b.y)>=(a.height+b.height)/2);
  }
});

test('the actual name painter uses live obstacles without querying them when no label is alive',()=>{
  const owner=caster(),world={time:1,fighters:[owner]},paint=[];let reads=0;
  const ctx={save(){},restore(){},measureText:t=>({width:t.length*20}),fillText(text,x,y){paint.push({text,x,y});}};
  const options={width:960,height:540,headY:()=>25,cssScale:1,get obstacles(){reads++;return[{x:0,y:0,width:960,height:70}];}};
  drawV105AbilityNames(ctx,world,options);assert.equal(reads,0);
  startV105AbilityName(world,owner,{name:definition.displayName,activationId:1});world.time=1.1;
  const [actual]=drawV105AbilityNames(ctx,world,options);assert.equal(reads,1);assert.ok(actual.y-actual.height/2>=70);
  assert.equal(paint[0].y,actual.y);assert.equal(v105AbilityNameSnapshot(world).active[0].lastPaint.y,actual.y);
  world.time=3;drawV105AbilityNames(ctx,world,options);assert.equal(reads,1);
});

test('an active boss name keeps its readable position until it is blocked or too far from its owner',()=>{
  const owner={id:1,kind:'kurome',side:'zombie',hp:100,combatReady:true,x:760,y:292};
  const world={time:1,fighters:[owner]};
  const ctx={save(){},restore(){},measureText:text=>({width:text.length*24}),fillText(){}};
  const options={width:960,height:540,headY:()=>215,cssScale:1};
  startV105AbilityName(world,owner,{name:'追跡眼',source:'enemy'});
  world.time=1.1;
  const [first]=drawV105AbilityNames(ctx,world,{...options,occupied:[{x:715,y:183,width:90,height:35}]});

  world.time=1.2;
  owner.x+=8;
  const [steady]=drawV105AbilityNames(ctx,world,options);
  assert.deepEqual([steady.x,steady.y],[first.x,first.y]);

  world.time=1.3;
  const obstruction={x:steady.x-5,y:steady.y-5,width:10,height:10};
  const [moved]=drawV105AbilityNames(ctx,world,{...options,obstacles:[obstruction]});
  assert.ok(moved.x+moved.width/2<=obstruction.x||moved.x-moved.width/2>=obstruction.x+obstruction.width
    ||moved.y+moved.height/2<=obstruction.y||moved.y-moved.height/2>=obstruction.y+obstruction.height);

  world.time=1.4;
  owner.x=340;
  const [followed]=drawV105AbilityNames(ctx,world,options);
  assert.equal(followed.x,owner.x);
});

test('cropped mobile canvas bounds prevent moving a label above the visible battlefield',()=>{
  const bounds={left:0,top:78,right:960,bottom:464},obstacles=[{x:0,y:78,width:960,height:62},{x:286,y:144,width:388,height:31}];
  const rows=[{ownerId:1,name:'増殖室離床',headX:560,headY:35},{ownerId:2,name:'Ω大剣薙ぎ払い',headX:930,headY:25}];
  const placed=layoutV105AbilityNames(rows,{width:960,height:540,fontSize:22,measure:t=>t.length*22,obstacles,bounds});
  for(const p of placed){assert.ok(p.y-p.height/2>=bounds.top);assert.ok(p.y+p.height/2<=bounds.bottom);assert.ok(p.x-p.width/2>=bounds.left);assert.ok(p.x+p.width/2<=bounds.right);}
});

test('a boss name placed to one side stays on that side as space opens in a crowd',()=>{
  const owner={id:23,kind:'kurome',side:'zombie',hp:100,combatReady:true,x:768,y:292};
  const world={time:1,fighters:[owner]};
  const ctx={save(){},restore(){},measureText:text=>({width:text.length*24}),fillText(){}};
  const options={width:960,height:390,headY:()=>151,cssScale:1};
  const wall={x:640,y:0,width:220,height:390};
  startV105AbilityName(world,owner,{name:'追跡眼',source:'enemy'});
  world.time=1.1;
  const [side]=drawV105AbilityNames(ctx,world,{...options,obstacles:[wall]});
  assert.ok(side.x>owner.x+125);

  world.time=1.2;
  owner.x+=4;
  const [steady]=drawV105AbilityNames(ctx,world,options);
  assert.deepEqual([steady.x,steady.y],[side.x,side.y]);

  world.time=1.3;
  const blocker={x:side.x-5,y:side.y-5,width:10,height:10};
  const [moved]=drawV105AbilityNames(ctx,world,{...options,obstacles:[blocker]});
  assert.ok(moved.x>owner.x+80);
  assert.ok(Math.hypot(moved.x-side.x,moved.y-side.y)<=side.height+5);
  assert.ok(moved.y+moved.height/2<=blocker.y||moved.y-moved.height/2>=blocker.y+blocker.height);

  world.time=1.4;
  owner.x=650;
  const [followed]=drawV105AbilityNames(ctx,world,options);
  assert.equal(followed.x,owner.x);
});

const point=(m,p)=>[m[0]*p[0]+m[2]*p[1]+m[4],m[1]*p[0]+m[3]*p[1]+m[5]];
const ctx=new Proxy({},{get:(_target,key)=>key==='drawImage'?()=>{}:()=>{},set:()=>true});
test('ground strikes move original held weapons to the actual boot floor and recover with attached original limbs',()=>{
  for(const kind of ['brute','takuya']){
    const atlas=atlases[kind],data=V105_GROUND_STRIKES[kind],owner={id:1,kind,hp:100,side:kind==='brute'?'human':'zombie',combatReady:true,x:300,y:300,knock:0},world={time:0};
    owner.animationPresentation={moving:false,locomotionPhase:0,locomotionSettle:1,direction:'right'};
    for(let n=0;n<=200;n++){
      const p=n/200;world.time=n/60;
      const state=p<.28?'wind-up':p<.7?'active':'recovery',progress=p<.28?p/.28:p<.7?(p-.28)/.42:(p-.7)/.3;
      const sample={requestedState:state,clipProgress:progress,abilityPresentation:kind==='brute'?'ground-slam':'slam'};
      let plan=v177JointPose(kind,sample,owner.animationPresentation,{grounded:true,actor:owner,world});
      plan=v105BipedFootPlan(kind,plan,{actor:owner,world,width:100,frame:{anchorX:.5},direction:'right'});
      const capture=v177CaptureJointPose(kind,plan),floor=Math.max(...data.soles.flatMap(s=>s.hull.map(v=>point(capture.lower[s.bone],v)[1])));
      const weaponBottom=Math.max(...data.weaponHull.map(v=>point(capture.upper[atlas.weaponBone],v)[1]));
      assert.ok(weaponBottom<=floor+.002,`${kind} phase ${p} actual weapon cannot pierce floor`);
      if(p>=.28&&p<=.55){assert.ok(plan.groundStrike?.contactReady,`${kind} phase ${p} real alpha contact required`);assert.ok(Math.abs(floor-weaponBottom)<.002);}
      for(const c of [...atlas.armConstraints,...atlas.legConstraints]){
        const leg=Boolean(c.hip),group=leg?'lower':'upper',parent=capture[leg&&c.parentUpper===false?'lower':'upper'][c.parentBone],a=c.hip??c.shoulder,b=c.knee??c.elbow,z=c.ankle??c.wrist;
        const pairs=[[point(parent,a),point(capture[group][c.upperBone],a)],[point(capture[group][c.upperBone],b),point(capture[group][c.lowerBone],b)],
          [point(capture[group][c.lowerBone],z),point(capture[group][c.effectorBone],c.effectorWrist??z)]];
        for(const [a,b]of pairs)assert.ok(Math.hypot(a[0]-b[0],a[1]-b[1])<.002,kind+' original chain attachment');
      }
      drawV177JointPose(ctx,{naturalWidth:100},kind,plan,0,0,100,100,{actor:owner,world});
    }
  }
});
test('station abilities retain their actual locked direction independently of the retired bitmap selector',()=>{
  for(const kind of ['grappler','gate-eater']){
    assert.equal(v105AbilityFacing({kind,animationPresentation:{direction:'left'},stationAbility:{phase:'windup',direction:1}}),'right');
    assert.equal(v105AbilityFacing({kind,stationAbility:{phase:'idle',direction:1}}),null);
  }
  assert.equal(v105AbilityFacing({kind:'sprinter',stationAbility:{phase:'burst'}}),'left');
});
test('a painted ground strike enters living stun and another stun without replacing its ability arms',()=>{
  const difference=(a,b)=>Math.max(...['lower','upper'].flatMap(g=>Object.keys(a[g]).flatMap(bone=>a[g][bone].map((v,i)=>Math.abs(v-b[g][bone][i])))));
  for(const kind of ['brute','takuya']){
    const owner={id:1,kind,hp:100,side:kind==='brute'?'human':'zombie',combatReady:true,x:300,y:300,knock:0,attackSequence:1,stunned:0},world={time:0};
    const runtime={moving:false,locomotionPhase:0,locomotionSettle:1,direction:'right',elapsedSeconds:0,transitionCount:0};owner.animationPresentation=runtime;
    let first=v177JointPose(kind,{requestedState:'active',clipProgress:(.4-.28)/.42,abilityPresentation:kind==='brute'?'ground-slam':'slam'},runtime,{grounded:true,actor:owner,world});
    first=v105BipedFootPlan(kind,first,{actor:owner,world,width:100,frame:{anchorX:.5},direction:'right'});
    const paint=plan=>{drawV177JointPose(ctx,{naturalWidth:100},kind,plan,0,0,100,100,{actor:owner,world});return v177CaptureJointPose(kind,plan);};
    let previous=paint(first);
    for(const epoch of [1,2]){
      Object.assign(runtime,{state:'incapacitated',transitionCount:epoch,elapsedSeconds:0});owner.stunned=.4;
      for(const t of [0,1e-8,.02,.07]){
        world.time+=t;runtime.elapsedSeconds=t;owner.stunned=.4-t;
        const next=v177JointPose(kind,{requestedState:'incapacitated'},runtime,{grounded:true,actor:owner,world,stunRemaining:owner.stunned});
        const captured=v177CaptureJointPose(kind,next);
        if(t<=1e-8)assert.ok(difference(previous,captured)<.002,`${kind} epoch${epoch} entry/epsilon must keep actual painted anatomy: ${difference(previous,captured)}`);
        previous=paint(next);
      }
    }
  }
});
test('shared biped walk-stop-turn-attack return keeps original leg identities and fixed knee/ankle attachments',()=>{
  for(const kind of ['brute','guardian','tky','takuya','takuya-omega','crazy-king','kumaverson','babayaga','brawler']){
    const atlas=atlases[kind],owner={id:1,kind,hp:100,side:'human',combatReady:true,x:300,y:300,knock:0},world={time:0};
    let previous;
    for(let n=0;n<150;n++){
      world.time=n/60;const moving=n<30,phase=moving?n/80:.37,direction=n<65?'right':'left';
      owner.x=300+(moving?n*.7:21);owner.animationPresentation={moving,locomotionPhase:phase,locomotionSettle:moving?0:1,direction};
      const state=n>=105&&n<125?'active':'move',sample={requestedState:state,clipProgress:state==='active'?(n-105)/20:phase};
      let plan=v177JointPose(kind,sample,owner.animationPresentation,{grounded:true,actor:owner,world});
      plan=v105BipedFootPlan(kind,plan,{actor:owner,world,width:100,frame:{anchorX:.5},direction});
      assert.ok(plan?.bipedFeet,kind);
      const captured=v177CaptureJointPose(kind,plan);
      for(const leg of atlas.legConstraints){
        const parent=captured[leg.parentUpper===false?'lower':'upper'][leg.parentBone];
        const pairs=[[point(parent,leg.hip),point(captured.lower[leg.upperBone],leg.hip)],
          [point(captured.lower[leg.upperBone],leg.knee),point(captured.lower[leg.lowerBone],leg.knee)],
          [point(captured.lower[leg.lowerBone],leg.ankle),point(captured.lower[leg.effectorBone],leg.ankle)]];
        for(const [a,b]of pairs)assert.ok(Math.hypot(a[0]-b[0],a[1]-b[1])<.002,JSON.stringify({kind,n,leg:leg.effectorBone,a,b}));
      }
      if(previous&&n===65)for(let i=0;i<2;i++)if(plan.bipedFeet.feet[i].height===0&&previous.feet[i].height===0)
        assert.ok(Math.abs(plan.bipedFeet.feet[i].x-previous.feet[i].x)<.0001,'turn retains its ground support');
      if(moving)assert.ok(plan.bipedFeet.feet.some(f=>f.height<1e-7),kind+' walking retains a support boot');
      if(n===104)assert.equal(plan.bipedFeet.facing,-1,kind+' stationary turn completes before the next attack');
      drawV177JointPose(ctx,{naturalWidth:100},kind,plan,0,0,100,100,{actor:owner,world});previous=plan.bipedFeet;
    }
  }
});
test('every shared two-leg caller transfers a cancelled pursuit as actual net motion',()=>{
  const kinds=Object.entries(atlases).filter(([,atlas])=>atlas.type==='rigid-parts'&&atlas.legConstraints?.length===2);
  let exercised=0;
  for(const [kind]of kinds)for(const direction of ['right','left']){
    const owner={id:1,kind,hp:100,side:'human',combatReady:true,x:300,y:300,knock:0};
    const reference={...owner},world={time:0,fighters:[owner]},control={time:0,fighters:[reference]};
    for(let n=0;n<90;n++){
      const runtime={moving:false,locomotionPhase:.37,locomotionSettle:1,direction};
      owner.animationPresentation={...runtime};reference.animationPresentation={...runtime};
      world.time=control.time=n/60;
      if(n>=10){owner.x+=.00258211726816171;recordV177JointBodyShift(owner,world,.00258211726816171-29/60);}
      const sample={requestedState:'move',clipProgress:.37};
      const source=v177JointPose(kind,sample,owner.animationPresentation,{grounded:true,actor:owner,world});
      const normal=v177JointPose(kind,sample,reference.animationPresentation,{grounded:true,actor:reference,world:control});
      const plan=v105BipedFootPlan(kind,source,{actor:owner,world,width:100,frame:{anchorX:.5},direction});
      const expected=v105BipedFootPlan(kind,normal,{actor:reference,world:control,width:100,frame:{anchorX:.5},direction});
      if(!source.groundedMotion){assert.equal(plan,source);break;}
      assert.ok(plan.bipedFeet,kind);
      if(n===0)exercised++;
      for(let i=0;i<2;i++){
        assert.ok(Math.abs(plan.bipedFeet.feet[i].x-expected.bipedFeet.feet[i].x-(owner.x-reference.x))<1e-9,kind);
        assert.equal(plan.bipedFeet.feet[i].height,expected.bipedFeet.feet[i].height,kind);
        assert.equal(plan.bipedFeet.feet[i].flight?.endAt,expected.bipedFeet.feet[i].flight?.endAt,kind);
      }
      const actualPose=v177CaptureJointPose(kind,plan),expectedPose=v177CaptureJointPose(kind,expected);
      for(const [bone,matrix]of Object.entries(actualPose.lower))for(let i=0;i<6;i++)
        assert.ok(Math.abs(matrix[i]-expectedPose.lower[bone][i])<1e-9,`${kind}/${direction}/${bone} original local anatomy`);
      drawV177JointPose(ctx,{naturalWidth:100},kind,plan,0,0,100,100,{actor:owner,world});
      drawV177JointPose(ctx,{naturalWidth:100},kind,expected,0,0,100,100,{actor:reference,world:control});
    }
  }
  assert.ok(exercised>0);
});

test('current rig samples advance the affected manual and station windup/release/recovery clocks',()=>{
  const base={requestedState:'special',clipProgress:0,bodyScale:1.12};
  for(const kind of ['brute','guardian','kumaverson','medic','tky','mrs-chiha','zakimiya','miyamoto-musashi','babayaga','engineer']){
    const d=definitions[kind],owner={kind,side:'human',hp:100,combatReady:true};
    for(const p of [0,.5,1]){
      owner.manualAbility={kind,phase:'windup',windupRemaining:d.windupSeconds*(1-p)};
      const sample=v105CurrentAbilitySample(owner,base,{manualDefinition:d});
      assert.equal(sample.bodyScale,1.12,'ability retains the current person scale');
      if(kind==='zakimiya'){
        assert.equal(sample.requestedState,p*d.windupSeconds<.4?'wind-up':'active');
        const expected=p*d.windupSeconds<.4?p*d.windupSeconds/.4:(p*d.windupSeconds-.4)/(d.windupSeconds-.4);
        assert.ok(Math.abs(sample.clipProgress-expected)<1e-9);
      }else{assert.equal(sample.requestedState,'wind-up');assert.equal(sample.clipProgress,p);}
      assert.ok(v177JointPose(kind,sample,{locomotionPhase:0,locomotionSettle:1},{grounded:true}),kind);
    }
  }
  const enemy={kind:'grappler',side:'zombie',hp:100,combatReady:true,stationAbility:{phase:'windup',remainingSeconds:STATION_ENEMY_TUNING.karamite.windupSeconds*.5}};
  assert.equal(v105CurrentAbilitySample(enemy,base,{station:STATION_ENEMY_TUNING}).clipProgress,.5);
  const gunner={kind:'gunner',side:'human',hp:100,combatReady:true};
  const d=definitions.gunner;
  for(let i=0;i<d.burstCount;i++){
    const elapsed=d.aimSeconds+i*d.burstIntervalSeconds+.001;
    gunner.manualAbility={kind:'gunner',phase:'windup',abilityElapsed:elapsed,windupRemaining:d.windupSeconds-elapsed};
    assert.equal(v105CurrentAbilitySample(gunner,base,{manualDefinition:d}).requestedState,'active',`actual muzzle ${i}`);
  }
  for(const kind of ['gunner','zakimiya']){
    const d=definitions[kind],owner={kind,side:'human',hp:100,combatReady:true,
      manualAbility:{kind,phase:'recovery',windupRemaining:d.recoverySeconds-.00000001}};
    const next=v105CurrentAbilitySample(owner,base,{manualDefinition:d});
    assert.equal(next.requestedState,'recovery',kind+' returns directly after the actual last release');
    assert.ok(next.clipProgress<1e-6);
  }
});

test('HUD-constrained skill names leave the casting face and raised gun clear',()=>{
  const overlaps=(a,b)=>a.x+a.width/2>b.x&&a.x-a.width/2<b.x+b.width&&a.y+a.height/2>b.y&&a.y-a.height/2<b.y+b.height;
  for(const width of [740,844]){
    const headX=Math.round(width*.38),faceAndGrip={x:headX-18,y:155,width:58,height:46};
    const rows=[{name:'精密排除',ownerId:1,headX,headY:138,owner:{y:240}}];
    const [placed]=layoutV105AbilityNames(rows,{width,height:340,fontSize:22,measure:text=>text.length*22,
      bounds:{left:0,top:142,right:width,bottom:330},obstacles:[{x:0,y:0,width,height:142}]});
    assert.equal(overlaps(placed,faceAndGrip),false,'The skill text must not cover the casting face or grip');
    assert.ok(placed.x-placed.width/2>=0&&placed.x+placed.width/2<=width);
    assert.ok(placed.y-placed.height/2>=142&&placed.y+placed.height/2<=330);
  }
});

test('with headroom a skill name stays above its own actor instead of moving aside',()=>{
  const headX=300,headY=138;
  const [placed]=layoutV105AbilityNames([{name:'精密排除',ownerId:1,headX,headY,owner:{y:240}}],
    {width:844,height:340,fontSize:22,measure:text=>text.length*22});
  assert.equal(placed.x,headX);
  assert.ok(placed.y+placed.height/2<headY+7);
});

test('edge casters keep their skill names on screen while leaving the face clear',()=>{
  const overlap=(a,b)=>a.x+a.width/2>b.x&&a.x-a.width/2<b.x+b.width&&a.y+a.height/2>b.y&&a.y-a.height/2<b.y+b.height;
  for(const headX of [24,716]){
    const [placed]=layoutV105AbilityNames([{name:'制圧掃射',ownerId:1,headX,headY:138,owner:{y:240}}],
      {width:740,height:340,fontSize:22,measure:text=>text.length*22,
        bounds:{left:0,top:142,right:740,bottom:330},obstacles:[{x:0,y:0,width:740,height:142}]});
    assert.ok(placed.x-placed.width/2>=0&&placed.x+placed.width/2<=740);
    assert.equal(overlap(placed,{x:headX-18,y:155,width:58,height:46}),false);
  }
});

test("a live skill name avoids the enemy health bar beneath it on a phone", () => {
  const owner = caster();
  const world = { time: 1, fighters: [owner] };
  const paint = [];
  const ctx = { save() {}, restore() {}, measureText: text => ({ width: text.length * 22 }),
    fillText(text, x, y) { paint.push({ text, x, y }); } };
  const enemyBar = { x: owner.x - 16, y: 158, width: 32, height: 6 };
  const options = { width: 844, height: 390, headY: () => 175, cssScale: 1 };
  startV105AbilityName(world, owner, { name: definition.displayName, activationId: 1 });
  world.time = 1.1;

  const [unprotected] = drawV105AbilityNames(ctx, world, options);
  assert.equal(unprotected.y, 160);
  const [actual] = drawV105AbilityNames(ctx, world, { ...options, occupied: [enemyBar] });
  assert.ok(actual.y + actual.height / 2 <= enemyBar.y ||
    actual.y - actual.height / 2 >= enemyBar.y + enemyBar.height ||
    actual.x + actual.width / 2 <= enemyBar.x ||
    actual.x - actual.width / 2 >= enemyBar.x + enemyBar.width);
  assert.equal(paint.at(-1).text, definition.displayName);
});
