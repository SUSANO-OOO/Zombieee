import {V100_BALLISTIC_MATERIAL_ART} from './v100BallisticMaterialArt.js';
import {combatVariation,drawRasterPlume} from './v100RasterAtmosphere.js';

const profiles=Object.freeze({
 ranger:{glint:1,casing:4,caseWidth:6.8},
 medic:{glint:1,casing:4,caseWidth:6.2},
 babayaga:{glint:2,casing:3,caseWidth:5.6},gunner:{glint:1,casing:4,caseWidth:6.8},
 'red-panther-smg':{glint:0,casing:3,caseWidth:6},
 'red-panther-commander':{glint:0,casing:3,caseWidth:6},
 crawler:{glint:1,casing:5,caseWidth:8.8},
});
const selectedArt=new WeakMap();
export function clearV100BallisticArtwork(world){selectedArt.delete(world);}

// Optional art is selected once for the actual battle, rather than keyed to
// pooled shots or their temporary socket copies. Late decode waits for reset.
function artworkFor(objects,world){
 const key=world&&typeof world==='object'?world:objects;
 if(!selectedArt.has(key)){
  const candidate=objects?.[V100_BALLISTIC_MATERIAL_ART.materials.id];
  selectedArt.set(key,candidate?.complete&&candidate.naturalWidth===768&&candidate.naturalHeight===512?candidate:null);
 }
 return selectedArt.get(key);
}
function paintCell(ctx,image,frame,width,height,alpha){
 ctx.globalAlpha=alpha;
 ctx.drawImage(image,frame.frame%3*256,Math.floor(frame.frame/3)*256,256,256,
  -frame.anchorX*width,-frame.anchorY*height,width,height);
}
export const V100_PRECISION_RIFLE_TAIL_SECONDS=.34;

// The precision hit is already committed. Briefly reveal the actual
// muzzle-to-contact path, followed by smoke from the same painted origin.
export function drawV100PrecisionRifleRelease(ctx,objects,world,{origin,end},elapsed){
 const dx=end.x-origin.x,dy=end.y-origin.y,distance=Math.hypot(dx,dy);
 if(!(distance>1)||elapsed<0||elapsed>=V100_PRECISION_RIFLE_TAIL_SECONDS)return;
 const angle=Math.atan2(dy,dx);
 if(elapsed<.12){
  const image=artworkFor(objects,world);
  const fade=(1-elapsed/.12)**1.55;
  const frame=V100_BALLISTIC_MATERIAL_ART.materials.frames[profiles.ranger.glint];
  ctx.save();ctx.translate(end.x,end.y);ctx.rotate(angle);
  ctx.shadowBlur=0;ctx.globalCompositeOperation='lighter';
  if(image){
   paintCell(ctx,image,frame,distance/(frame.anchorX-.08),26,.94*fade);
  }else{
   const steel=objects?.['v104-steel'];
   if(steel?.complete&&steel.naturalWidth){ctx.globalAlpha=.54*fade;ctx.drawImage(steel,-distance,-2.8,distance,5.6);}
  }
  ctx.restore();
 }
 const age=elapsed/V100_PRECISION_RIFLE_TAIL_SECONDS;
 drawRasterPlume(ctx,objects?.['v100-dust'],{x:origin.x+dx/distance*age*14,y:origin.y-1-age*9,
  width:17+age*31,height:8+age*12,alpha:.42*(1-age)**1.4,rotation:angle});
}

export function drawV100BallisticShot(ctx,objects,shot,{x,y,ux,uy,p,elapsed,distance,weapon,weaponProfile},world){
 const profile=profiles[weapon];
 if(!profile||shot?.style==='melee')return false;
 // Healing pulses resolve to the medic presentation too. Only the real
 // carbine packet may select firearm artwork.
 if(weapon==='medic'&&(shot.weapon!=='medic'||shot.style!=='projectile'||shot.side!=='human'))return false;
 if(!objects||typeof objects!=='object'||!(shot?.life>0)||!(distance>0)||p<0||p>1||elapsed<0
  ||![x,y,ux,uy,p,elapsed,distance,shot.x,shot.y,shot.life].every(Number.isFinite)||Math.hypot(ux,uy)<.001)return true;
 const image=artworkFor(objects,world),art=V100_BALLISTIC_MATERIAL_ART.materials;
 const inherited=Number.isFinite(ctx.globalAlpha)?ctx.globalAlpha:1;
 const angle=Math.atan2(uy,ux),seed=(shot.sourceId??0)*17+(shot.targetId??0)*7+(shot.shotIndex??0)*31;
 // Red Panther hits are already resolved when their visual shot is emitted.
 // Show and fade that committed trace immediately, without inventing travel.
 const instantHit=shot.side==='zombie'&&(weapon==='red-panther-smg'||weapon==='red-panther-commander')&&shot.impactDelaySeconds===0;
 if(instantHit&&![shot.tx,shot.ty].every(Number.isFinite))return true;
 const instantFade=instantHit?Math.min(1,shot.life/(Number.isFinite(shot.duration)&&shot.duration>0?shot.duration:.16)):1;
 const flightProgress=instantHit?1:p;
 if(p<1||instantHit){
  const tail=(weapon==='crawler'?46:weaponProfile?.trail==='high-velocity'?38:weaponProfile?.trail==='burst-tracer'?30:24)
   *Math.max(.78,Math.min(1.24,distance/240));
  ctx.save();ctx.translate(instantHit?shot.tx:x,instantHit?shot.ty:y);ctx.rotate(angle);ctx.shadowBlur=0;ctx.globalCompositeOperation='source-over';
  if(image){
   const frame=art.frames[profile.glint],width=Math.min(tail/Math.max(.25,frame.anchorX-.13),distance*flightProgress/frame.anchorX);
   const height=(profile.glint===2?12:profile.glint===0?14:18)*(1+combatVariation(seed,81)*.08);
   if(width>0)paintCell(ctx,image,frame,width,height,inherited*(profile.glint===2?.84:.94)*instantFade);
  }else{
   // The older pack has the existing painted steel-motion texture. It supplies
   // a short flight glint, never the former lozenge or vector beam. Optional
   // spent-case detail waits for the new verified material.
   const fallback=objects?.['v104-steel'],width=Math.min(tail,distance*flightProgress);
   if(fallback?.complete&&fallback.naturalWidth&&fallback.naturalHeight&&width>0){
    ctx.globalAlpha=inherited*.68*instantFade;ctx.drawImage(fallback,-width,-1.6,width,3.2);
   }
  }
  ctx.restore();
 }
 const sidearm=weapon==='babayaga'&&shot.side==='human'&&shot.style==='projectile';
 if(sidearm&&elapsed<.16){
  const t=elapsed/.16;
  drawRasterPlume(ctx,objects['v100-dust'],{x:shot.x+ux*(4+15*t),y:shot.y+uy*12*t-10*t*t,
   width:11+26*t,height:5+15*t,alpha:inherited*.47*(1-t)**1.3,rotation:angle});
 }
 if(image&&sidearm&&shot.casing&&elapsed<.17){
  // Eject from the slide, behind the suppressor. A case falls downwards
  // for either facing and continues spinning after the bullet has landed.
  const sign=ux<0?-1:1,t=elapsed/.17;
  const frame=art.frames[profile.casing],size=profile.caseWidth/frame.bodyWidthFraction;
  ctx.save();ctx.translate(shot.x-sign*(19+23*t),shot.y-2-54*t+66*t*t);
  ctx.rotate(sign*(.45+11*t));ctx.shadowBlur=0;ctx.globalCompositeOperation='source-over';
  paintCell(ctx,image,frame,size,size,inherited*(1-t*t));ctx.restore();
 }else if(!sidearm&&image&&shot.casing&&p<.52){
  const eject=4+(shot.shotIndex??0)*1.8+p*12;
  const frame=art.frames[profile.casing],size=profile.caseWidth/frame.bodyWidthFraction;
  ctx.save();ctx.translate(shot.x-ux*3-uy*eject,shot.y-uy*3+ux*eject+p*p*9);
  ctx.rotate(angle+p*8);ctx.shadowBlur=0;ctx.globalCompositeOperation='source-over';
  paintCell(ctx,image,frame,size,size,inherited*Math.max(0,1-p*1.6));ctx.restore();
 }
 // Actual damage already owns the authored V102 wound/impact presentation.
 // A projectile must not linger as a glowing dot or invent later hit splinters.
 return true;
}
