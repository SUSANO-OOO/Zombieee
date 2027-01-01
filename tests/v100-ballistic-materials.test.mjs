import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {V100_BALLISTIC_MATERIAL_ART} from '../app/v100BallisticMaterialArt.js';
import {drawV100BallisticShot} from '../app/v100BallisticVfx.js';
import {drawV100NaoTreatmentShot} from '../app/v100NaoShotVfx.js';
import {clearV100ContactQueue,drawV100Muzzle} from '../app/v100CombatVfx.js';
import {weaponProfileForUnit,ENEMY_FIREARM_WEAPON_PROFILE} from '../app/combatPresentation.js';
import {enemyProjectilePresentationFor} from '../app/enemyVfxPresentation.js';
import {requiredBattleAssetPlan} from '../app/battleAssetPlan.js';
import {V100_STAGE_IDS} from '../app/v100Registry.js';
import {verifiedPwaArtworkPaths} from '../app/pwaArtworkAvailability.js';
import {combatVariation} from '../app/v100RasterAtmosphere.js';

const art=V100_BALLISTIC_MATERIAL_ART.materials,image={complete:true,naturalWidth:768,naturalHeight:512};
const shot=(weapon='ranger')=>({weapon,style:'projectile',side:'human',x:320,y:240,tx:480,ty:260,life:.15,sourceId:1,targetId:2,shotIndex:2,casing:true});
const params=(weapon='ranger',patch={})=>({weapon,x:360,y:245,ux:1,uy:0,p:.25,elapsed:.03,distance:160,weaponProfile:weaponProfileForUnit(weapon),...patch});
function canvas(){
 const calls=[],stack=[];const c={globalAlpha:.73,globalCompositeOperation:'screen',shadowBlur:9,x:0,y:0,rotation:0,
  save(){stack.push([this.globalAlpha,this.globalCompositeOperation,this.shadowBlur,this.x,this.y,this.rotation]);},
  restore(){[this.globalAlpha,this.globalCompositeOperation,this.shadowBlur,this.x,this.y,this.rotation]=stack.pop();},
  translate(x,y){this.x+=x;this.y+=y;},rotate(r){this.rotation+=r;},
  drawImage(...args){calls.push({args,x:this.x,y:this.y,rotation:this.rotation,alpha:this.globalAlpha});}};
 return {c,calls,assertRestored(){assert.deepEqual([c.globalAlpha,c.globalCompositeOperation,c.shadowBlur,c.x,c.y,c.rotation],[.73,'screen',9,0,0,0]);assert.equal(stack.length,0);}};
}

test('current rifle, suppressed pistol, SMG and handgun identities select the proper real materials',()=>{
 const kinds={ranger:[1,4,6.8],medic:[1,4,6.2],babayaga:[2,3,5.6],gunner:[1,4,6.8],
  'red-panther-smg':[0,3,6],'red-panther-commander':[0,3,6],crawler:[1,5,8.8]};
 for(const [kind,[glint,caseFrame,bodyWidth]]of Object.entries(kinds)){
  const e=shot(kind),p=params(kind),world={marker:'unchanged'},before=JSON.stringify({e,p,world}),v=canvas();
  const original=Math.random;Math.random=()=>{throw Error('rendering consumed simulation randomness');};
  try{assert.equal(drawV100BallisticShot(v.c,{[art.id]:image},e,p,world),true);}finally{Math.random=original;}
  assert.equal(v.calls.length,2);assert.equal(JSON.stringify({e,p,world}),before);v.assertRestored();
  for(const [index,frame]of [glint,caseFrame].entries()){
   const draw=v.calls[index],a=draw.args;assert.equal(a[0],image);
   assert.deepEqual(a.slice(1,5),[frame%3*256,Math.floor(frame/3)*256,256,256]);
   assert.ok(Math.abs(a[5]+art.frames[frame].anchorX*a[7])<1e-8);
   assert.ok(Math.abs(a[6]+art.frames[frame].anchorY*a[8])<1e-8);assert.ok(draw.alpha>0&&draw.alpha<=.73);
  }
  assert.ok(Math.abs(v.calls[1].args[7]*art.frames[caseFrame].bodyWidthFraction-bodyWidth)<1e-8);
 }
});

test('the slide catches light only during the first hot frames of a suppressed shot',()=>{
 const dust={complete:true,naturalWidth:64,naturalHeight:64};
 function flash(weapon,elapsed,mist=dust){
  const v=canvas();
  drawV100Muzzle(v.c,{'v100-muzzle':image,'v100-dust':mist},{...shot(weapon),elapsed});
  v.assertRestored();return v.calls;
 }
 const [hot,light]=flash('babayaga',0);
 assert.equal(light.args[0],dust);
 assert.deepEqual([light.x,light.y,light.rotation],[hot.x,hot.y,hot.rotation]);
 assert.ok(light.args[1]<0&&light.alpha>flash('babayaga',.025)[1].alpha);
 assert.equal(flash('babayaga',.05).length,1);
 assert.equal(flash('babayaga',.055).length,0);
 assert.equal(flash('babayaga',0,null).length,1);
 assert.equal(flash('ranger',0).length,1);
});

test('a suppressed case leaves the slide and falls with gravity in either facing after the bullet lands',()=>{
 const world={},e=shot('babayaga'),dust={complete:true,naturalWidth:64,naturalHeight:64};
 const objects={[art.id]:image,'v100-dust':dust};
 for(const ux of [-1,1]){
  const draw=(elapsed,casing=true)=>{
   const v=canvas();
   drawV100BallisticShot(v.c,objects,{...e,casing},params('babayaga',{ux,elapsed,p:Math.min(1,elapsed/.12)}),world);
   v.assertRestored();return v.calls;
  };
  const cases=[0,.07,.155].map(t=>draw(t).find(c=>c.args[0]===image&&c.args[2]===256));
  const [start,apex,fall]=cases;
  assert.ok(cases.every(c=>(c.x-e.x)*ux<0));
  assert.ok(apex.y<start.y-8&&fall.y>start.y);
  assert.ok((fall.x-apex.x)*ux<0&&fall.alpha<apex.alpha);
  const smoke=draw(.08).find(c=>c.args[0]===dust);
  assert.ok((smoke.x-e.x)*ux>0&&smoke.y<e.y);
  assert.deepEqual(draw(.17),[]);
  assert.deepEqual(draw(.16,false),[]);
 }
});

test('flight glints follow the actual trajectory, cannot start behind the muzzle and do not linger at impact',()=>{
 const world={},e=shot(),objects={[art.id]:image};
 for(const [ux,uy]of [[1,0],[-1,0],[.6,.8]])for(const p of [.01,.1,.49,.9]){
  const v=canvas(),input=params('ranger',{ux,uy,p});drawV100BallisticShot(v.c,objects,e,input,world);
  const flight=v.calls[0],frame=art.frames[1];
  assert.equal(flight.x,input.x);assert.equal(flight.y,input.y);assert.equal(flight.rotation,Math.atan2(uy,ux));
  assert.ok(flight.args[7]*frame.anchorX<=input.distance*p+1e-9,'full source box does not extend behind the real launch point');
  v.assertRestored();
 }
 const impact=canvas();assert.equal(drawV100BallisticShot(impact.c,objects,e,params('ranger',{p:1,elapsed:.12}),world),true);
 assert.equal(impact.calls.length,0,'actual damage owns hit effects; no frozen dot or invented later splinters');
 const noCase=canvas();drawV100BallisticShot(noCase.c,objects,{...e,casing:false},params(),world);assert.equal(noCase.calls.length,1);
 const invalid=[{p:NaN},{p:-1},{p:1.1},{x:Infinity},{elapsed:-1},{ux:0,uy:0}];
 for(const patch of invalid){const v=canvas();assert.equal(drawV100BallisticShot(v.c,objects,e,params('ranger',patch),world),true);assert.equal(v.calls.length,0);v.assertRestored();}
 for(const life of [0,-1,NaN,Infinity]){const v=canvas();assert.equal(drawV100BallisticShot(v.c,objects,{...e,life},params(),world),true);assert.equal(v.calls.length,0);}
});

test('a missing or late atlas retains painted flight fallback for the battle, and the existing reset enables new material',()=>{
 const fallback={complete:true,naturalWidth:512,naturalHeight:512},world={},objects={'v104-steel':fallback};
 const first=canvas();drawV100BallisticShot(first.c,objects,shot(),params(),world);assert.equal(first.calls.length,1);assert.equal(first.calls[0].args[0],fallback);
 objects[art.id]=image;
 const next=canvas();drawV100BallisticShot(next.c,objects,shot('babayaga'),params('babayaga'),world);assert.equal(next.calls.length,1);assert.equal(next.calls[0].args[0],fallback);
 clearV100ContactQueue(world);
 const reset=canvas();drawV100BallisticShot(reset.c,objects,shot(),params(),world);assert.equal(reset.calls.length,2);assert.ok(reset.calls.every(c=>c.args[0]===image));
 delete objects[art.id];const retained=canvas();drawV100BallisticShot(retained.c,objects,shot(),params(),world);assert.ok(retained.calls.every(c=>c.args[0]===image));
 const separate=canvas();drawV100BallisticShot(separate.c,objects,shot(),params(),{});assert.equal(separate.calls[0].args[0],fallback);
 for(const malformed of [{...image,complete:false},{...image,naturalWidth:0},{...image,naturalHeight:256}]){
  const v=canvas();drawV100BallisticShot(v.c,{'v104-steel':fallback,[art.id]:malformed},shot(),params(),{});assert.equal(v.calls[0].args[0],fallback);
 }
});

test('medical support, crossbow, thrown weapons, blades and infected projectiles cannot acquire firearm material',()=>{
 for(const kind of ['engineer','zakimiya','mrs-chiha','tky','spitter','kurome','guardian']){
  const v=canvas();assert.equal(drawV100BallisticShot(v.c,{[art.id]:image},shot(kind),params(kind),{}),false);assert.equal(v.calls.length,0);
 }
 const v=canvas();assert.equal(drawV100BallisticShot(v.c,{[art.id]:image},{...shot(),style:'melee'},params(),{}),false);
 const heal=canvas();assert.equal(drawV100BallisticShot(heal.c,{[art.id]:image},{...shot('medic'),weapon:undefined,style:undefined,effect:'medic',casing:false},params('medic'),{}),false);assert.equal(heal.calls.length,0);
 for(const patch of [{side:'zombie'},{style:undefined},{weapon:undefined}]){const invalid=canvas();assert.equal(drawV100BallisticShot(invalid.c,{[art.id]:image},{...shot('medic'),...patch},params('medic'),{}),false);assert.equal(invalid.calls.length,0);}
});

test('the actual immediate enemy-shot emitter paints its committed target at once without delaying damage or adding a case',async()=>{
 const text=await readFile('app/AshfallGame.tsx','utf8'),file=ts.createSourceFile('AshfallGame.tsx',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const node=file.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='addEnemyFirearmShot');assert.ok(node);
 const executable=ts.transpileModule(node.getText(file)+'\nthis.emit=addEnemyFirearmShot;',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
 for(const kind of Object.keys(ENEMY_FIREARM_WEAPON_PROFILE)){
  const world={definition:{missionConfig:{v100StageNumber:2}},targetHp:91},before=JSON.stringify(world),emitted=[];
  const scope={ENEMY_FIREARM_WEAPON_PROFILE,weaponAnchorForTarget:()=>({x:500,y:220}),
   addShot:(_g,x,y,tx,ty,life,side,duration,style,weapon,effect,sourceId,targetId,damageTargetId,emphasized,shotIndex,recoil,casing,hitStopSeconds,impactDelaySeconds)=>emitted.push({x,y,tx,ty,life,side,duration,style,weapon,effect,sourceId,targetId,damageTargetId,emphasized,shotIndex,recoil,casing,hitStopSeconds,impactDelaySeconds})};
  runInNewContext(executable,scope);scope.emit(world,{kind,side:'zombie',id:7},{x:400,y:260,id:8});
  assert.equal(emitted.length,1);assert.equal(JSON.stringify(world),before);
  const e=emitted[0];assert.equal(e.impactDelaySeconds,0);assert.equal(e.casing,false);assert.equal(e.damageTargetId,undefined);
  const first=canvas();drawV100BallisticShot(first.c,{[art.id]:image},e,params(kind,{x:e.x,y:e.y,p:0,elapsed:0,ux:-1,distance:100}),world);
  assert.equal(first.calls.length,1);assert.equal(first.calls[0].x,e.tx);assert.equal(first.calls[0].y,e.ty);assert.equal(first.calls[0].rotation,Math.PI);
  const later=canvas();drawV100BallisticShot(later.c,{[art.id]:image},{...e,life:.025},params(kind,{x:e.tx,y:e.ty,p:1,elapsed:.135,ux:-1,distance:100}),world);
  assert.equal(later.calls.length,1);assert.ok(later.calls[0].alpha<first.calls[0].alpha);
  const ended=canvas();drawV100BallisticShot(ended.c,{[art.id]:image},{...e,life:0},params(kind,{p:1,elapsed:.16}),world);assert.equal(ended.calls.length,0);
 }
});

test('ally flight and impact retain the previous paint with only the new suppressed ejection trajectory',()=>{
 const previous=execFileSync('git',['show','ac20bfa9c276be2b6f9f8bf175b78fcdd23921b1:app/v100BallisticVfx.js'],{encoding:'utf8'});
 const executable=ts.transpileModule(previous,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const scope={exports:{},require(name){
  if(name==='./v100BallisticMaterialArt.js')return {V100_BALLISTIC_MATERIAL_ART};
  if(name==='./v100RasterAtmosphere.js')return {combatVariation};throw Error('Unexpected dependency '+name);
 }};
 runInNewContext(executable,scope);
 for(const kind of ['babayaga','ranger','gunner'])for(const direction of [-1,1])for(const p of [0,.01,.1,.25,.519,.52,.99,1]){
  const before=canvas(),after=canvas(),e=shot(kind),input=params(kind,{p,ux:direction,elapsed:p*.12}),objects={[art.id]:image},world={};
  assert.equal(scope.exports.drawV100BallisticShot(before.c,objects,e,input,world),drawV100BallisticShot(after.c,objects,e,input,world));
  if(kind==='babayaga'){
   // Keep the historical cell, size and anchor. Only its transform, fade
   // and lifetime changed, including at the old cut-off at p=.52.
   const original=canvas(),t=input.elapsed/.17;
   scope.exports.drawV100BallisticShot(original.c,objects,e,{...input,p:0,elapsed:0},world);
   assert.equal(original.calls.length,1);
   if(p<.52)assert.deepEqual(before.calls.pop().args,original.calls[0].args);
   before.calls.push({args:original.calls[0].args,x:e.x-direction*(19+23*t),y:e.y-2-54*t+66*t*t,
    rotation:direction*(.45+11*t),alpha:.73*(1-t*t)});
   original.assertRestored();
  }
  assert.equal(JSON.stringify(before.calls),JSON.stringify(after.calls),kind+' phase '+p+' direction '+direction);
  before.assertRestored();after.assertRestored();
 }
});

test('the actual ordinary-shot consumer selects materials before legacy geometry and retains the live muzzle contract',async()=>{
 const text=await readFile('app/AshfallGame.tsx','utf8'),file=ts.createSourceFile('AshfallGame.tsx',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const node=file.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='drawAuthoredShotVfx');assert.ok(node);
 const executable=ts.transpileModule(node.getText(file)+'\nthis.paint=drawAuthoredShotVfx;',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
 for(const kind of ['ranger','medic','babayaga','gunner','red-panther-smg','red-panther-commander','crawler'])for(const muzzleOrigin of [{x:334,y:219},null]){
  const muzzles=[],v=canvas(),world={},objects={[art.id]:image},e=shot(kind);
  const scope={drawV100BallisticShot,drawV100NaoTreatmentShot,V100_CONTACT_WEAPONS:[],drawV100Muzzle:(_c,_o,data)=>muzzles.push(data),
   drawCombatRibbon:()=>{throw Error('legacy beam reached')},drawCombatSplinters:()=>{throw Error('legacy hit glyph reached')}};
  runInNewContext(executable,scope);
  assert.equal(scope.paint(v.c,e,{...params(kind),duration:.2,impactProgress:-1,enemyProjectile:enemyProjectilePresentationFor(kind),color:'#b7efff',v100StageObjects:objects,muzzleOrigin,world}),true);
  assert.equal(v.calls.length,2);assert.equal(muzzles.length,muzzleOrigin===null?0:1);
  if(muzzleOrigin){assert.equal(muzzles[0].x,334);assert.equal(muzzles[0].y,219);assert.equal(muzzles[0].weapon,kind);}
  v.assertRestored();
 }
 // The same resolved medic profile also represents automatic treatment.
 // Exercise the real consumer with an explicit muzzle position: it must
 // still return through recipient dressing before any firearm flash.
 const healCanvas=canvas(),gauze={complete:true,naturalWidth:1536,naturalHeight:1024};
 const healShot={side:'human',effect:'medic',sourceId:1,targetId:2,life:.28,duration:.32,x:300,y:200,tx:360,ty:200};
 const healWorld={fighters:[{id:1,side:'human',kind:'medic',hp:68},{id:2,side:'human',hp:42,x:360,y:230}]};
 const healScope={drawV100BallisticShot,drawV100NaoTreatmentShot,V100_CONTACT_WEAPONS:[],drawV100Muzzle:()=>{throw Error('treatment acquired a muzzle flash')},drawCombatRibbon:()=>{throw Error('legacy treatment geometry reached')}};
 runInNewContext(executable,healScope);assert.equal(healScope.paint(healCanvas.c,healShot,{...params('medic'),elapsed:.04,duration:.32,impactProgress:-1,enemyProjectile:null,color:'#79efac',v100StageObjects:{'quality-medic-gauze':gauze},muzzleOrigin:{x:334,y:219},world:healWorld}),true);
 assert.equal(healCanvas.calls.length,1);assert.equal(healCanvas.calls[0].args[0],gauze);healCanvas.assertRestored();
 assert.ok(text.includes('      world:g,'),'the actual world owns visual source choice');
});

test('the actual PWA gate and every V1 plan withhold uncommitted materials without blocking a battle',async()=>{
 const text=await readFile('app/PwaGate.tsx','utf8'),file=ts.createSourceFile('PwaGate.tsx',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX),declarations=new Map();
 function visit(node){if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&node.initializer)declarations.set(node.name.text,node.initializer.getText(file));ts.forEachChild(node,visit);}visit(file);
 const manifest={assets:[{path:art.path,hash:art.hash}]},storedHashes=new Set([art.hash]);
 const evaluate=extra=>runInNewContext(declarations.get('verifiedBallisticMaterialPaths'),{verifiedPwaArtworkPaths,V100_BALLISTIC_MATERIAL_ART,
  installedManifest:manifest,storedHashes,blocking:false,baseUrl:'/Zombieee/',offerDismissed:false,standalone:false,registrationFailureAcknowledged:false,...extra});
 assert.equal(evaluate({}),art.path);
 for(const extra of [{installedManifest:{assets:[]}},{storedHashes:new Set()},{blocking:true},
  {installedManifest:{assets:[{path:art.path,hash:'old'}]}},{installedManifest:null}])assert.equal(evaluate({...extra,offerDismissed:extra.installedManifest===null?false:true}),'');
 assert.equal(evaluate({installedManifest:null,offerDismissed:true}),art.path);
 for(const stageId of V100_STAGE_IDS){
  const before=requiredBattleAssetPlan({stageId}),after=requiredBattleAssetPlan({stageId,verifiedBallisticMaterialPaths:[art.path]});
  assert.ok(!before.stageObjects.some(a=>a.id===art.id));assert.ok(!before.paths.includes(art.path));
  assert.ok(after.stageObjects.find(a=>a.id===art.id)?.optional);assert.ok(after.optionalPaths.includes(art.path));assert.ok(!after.paths.includes(art.path));
 }
 const empty=Object.fromEntries([...declarations.keys()].filter(n=>/^verified[A-Z]\w*Paths$/.test(n)&&n!=='verifiedBattleArtworkPaths').map(n=>[n,'']));
 assert.equal(runInNewContext(declarations.get('verifiedBattleArtworkPaths'),{...empty,verifiedBallisticMaterialPaths:art.path}),art.path);
});

test('the selected six-role source reproduces its exact offline material and calibrated data',async()=>{
 execFileSync(process.execPath,['scripts/build-v100-ballistic-materials.mjs','--check'],{timeout:30000});
 const bytes=await readFile('public'+art.path),manifest=JSON.parse(await readFile('public/asset-manifest.json'));
 const row=manifest.assets.find(a=>a.path===art.path);assert.equal(row.bytes,56496);
 assert.equal(row.hash,'sha256-'+createHash('sha256').update(bytes).digest('hex'));assert.equal(row.hash,art.hash);assert.equal(row.criticality,'critical');
 assert.deepEqual(art.frames.map(f=>f.role),['pistol','rifle','suppressed','pistol-case','rifle-case','shell-case']);
});
