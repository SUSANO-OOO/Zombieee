import test from 'node:test';
import assert from 'node:assert/strict';
import {V100_STAGE_IDS} from '../app/v100Registry.js';
import {v100BattleDefinitionFor} from '../app/v100BattleAdapter.js';
import {v100MissionVehiclePlacements,drawV100MissionVehicles,drawV100MissionVehicleBody} from '../app/v100MissionVehicles.js';
const game=number=>({definition:v100BattleDefinitionFor(V100_STAGE_IDS[number-1]),stageMission:{integrity:500,maxIntegrity:500},baseHp:680});
const objects=Object.fromEntries(['transportStates','maintenanceStates','destinationStates'].map(name=>['v100-mission-vehicle-'+name,{name,complete:true,naturalWidth:1536}]));
function context(){const calls=[];return{calls,save(){},restore(){},beginPath(){},ellipse(...args){calls.push(['shadow',...args]);},fill(){},fillRect(){},drawImage(...args){calls.push(['image',...args]);}};}

test('each convoy member has its own ground depth and non-escort stages have no vehicle',()=>{
 for(const stage of [6,12,19,26]){
  const rows=v100MissionVehiclePlacements(game(stage),500,285);
  assert.equal(rows.length,stage===26?3:1);
  assert.deepEqual(rows.map(r=>r.y),stage===26?[253,285,317]:[285]);
  assert.deepEqual(rows.map(r=>r.x),stage===26?[350,500,650]:[500]);
 }
 assert.deepEqual(v100MissionVehiclePlacements(game(9),500,285),[]);
});

test('deferred ground pass paints markers and shadows but no duplicate vehicle bodies',()=>{
 for(const stage of [6,12,19,26]){
  const g=game(stage),ctx=context();
  assert.equal(drawV100MissionVehicles(ctx,g,objects,500,285,{deferBodies:true}),true);
  const markers=stage===19?0:1; // The bridge paints its separate gate and far shore.
  assert.equal(ctx.calls.filter(c=>c[0]==='image').length,markers,'ground pass contains no vehicle bodies');
  const placements=v100MissionVehiclePlacements(g,500,285);
  assert.equal(ctx.calls.filter(c=>c[0]==='shadow').length,placements.length);
  for(const p of placements)drawV100MissionVehicleBody(ctx,p,objects);
  assert.equal(ctx.calls.filter(c=>c[0]==='image').length,markers+placements.length);
  const full=context();drawV100MissionVehicles(full,g,objects,500,285);
  assert.deepEqual(ctx.calls.filter(c=>c[0]==='image'),full.calls.filter(c=>c[0]==='image'),'standalone audits keep identical authored body frames');
 }
});

test('all damage states retain the authored wheel anchor at each member ground position',()=>{
 for(const stage of [6,12,19,26])for(const integrity of [500,250,100,0]){
  const g=game(stage);g.stageMission.integrity=integrity;
  for(const p of v100MissionVehiclePlacements(g,500,285)){
   const ctx=context();drawV100MissionVehicleBody(ctx,p,objects);
   const [,image,left,top,,,dx,dy]=ctx.calls.find(c=>c[0]==='image');
   assert.equal(image.name,p.sprite.assetKey);
   assert.equal(dx+(p.sprite.frame[4]-left)*p.sprite.scale,p.x);
   assert.equal(dy+(p.sprite.frame[5]-top)*p.sprite.scale,p.y);
  }
 }
});

test('only a truck in front of a living combatant gets a local cutaway',()=>{
 const g=game(26);
 const actor=(x,y)=>({x,y,hp:75,combatReady:true,side:'human'});
 g.fighters=[actor(590,285),{...actor(700,240),side:'zombie'},
   actor(350,253),actor(350,320),actor(500,140),actor(900,240),
   {...actor(500,240),hp:0},{...actor(345,210),combatReady:false}];
 const trucks=v100MissionVehiclePlacements(g,500,285);
 assert.deepEqual(trucks.map(p=>p.occludedFighters?.map(f=>f.x)??[]),[[],[],[590,700]]);
 for(const stage of [6,12,19]) {
   const other=game(stage);
   other.fighters=[actor(500,250)];
   assert.equal(v100MissionVehiclePlacements(other,500,285)[0].occludedFighters,undefined);
 }
});

test('the truck mask only erases on a reusable layer and the main canvas retains its compositing mode',()=>{
 const g=game(26);
 g.fighters=[{x:640,y:285,hp:75,combatReady:true,side:'human'}];
 const truck=v100MissionVehiclePlacements(g,500,285)[2],ctx=context(),layers=[];
 ctx.globalCompositeOperation='source-over';
 ctx.canvas={ownerDocument:{createElement(){
   const layer=context();
   layer.clearRect=(...args)=>layer.calls.push(['clear',...args]);
   layer.createRadialGradient=()=>({addColorStop(){}});
   layer.drawImage=(...args)=>layer.calls.push([layer.globalCompositeOperation,...args]);
   const canvas={getContext:()=>layer};
   layers.push({canvas,layer});
   return canvas;
 }}};
 drawV100MissionVehicleBody(ctx,truck,objects);
 drawV100MissionVehicleBody(ctx,truck,objects);
 assert.equal(layers.length,2);
 const [{canvas,layer},mask]=layers;
 assert.deepEqual(layer.calls.map(c=>c[0]),['clear','source-over','destination-out','clear','source-over','destination-out']);
 assert.equal(layer.calls[1][1],objects['v100-mission-vehicle-transportStates']);
 assert.equal(layer.calls[2][1],mask.canvas);
 assert.equal(ctx.globalCompositeOperation,'source-over');
 assert.deepEqual(ctx.calls.map(c=>c[1]),[canvas,canvas]);
 const [, ,dx,dy]=ctx.calls[0];
 const [, ,mx,my,mw,mh]=layer.calls[2];
 assert.equal(dx+mx+mw/2,640);
 assert.equal(dy+my+mh/2,285-35);
});
