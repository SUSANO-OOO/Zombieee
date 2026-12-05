// The approved author's two-bone clothing weights and actual-travel gait.
// Mutable geometry belongs only to a shared painter; actor history owns foot plants.
const cycle=p=>((Number(p)||0)%1+1)%1;
const clamp=p=>Math.max(0,Math.min(1,Number(p)||0));
const smooth=p=>{const t=clamp(p);return t*t*(3-2*t);};
export const v177RangerLowerBob=(phase,settle)=>1.2*Math.cos(cycle(phase)*4*Math.PI)*(1-clamp(settle));

// A deep precision crouch can fold the inner edges of two original trouser
// panels across one another. Limit knee flexion against each actual ankle,
// retaining at least 80% of full leg extension while lowering the pelvis.
export function v177RangerPrecisionBrace(rig, phase, settle, feet, requested) {
  if (requested <= 0) return 0;
  const bob = v177RangerLowerBob(phase, settle);
  let depth = requested;
  for (const [i, leg] of rig.legs.entries()) {
    const dx = feet[i][0] - leg.hip[0];
    const extension = .8 * (leg.upperLength + leg.lowerLength);
    const minHeight = Math.sqrt(Math.max(0, extension * extension - dx * dx));
    depth = Math.min(depth, feet[i][1] - leg.hip[1] - bob - minHeight);
  }
  return Math.max(0, depth);
}

// Choose the smallest pelvis drop that keeps both planned boots and the
// authored bone lengths. A lane change or interrupted step can briefly put
// a world-space boot just beyond its leg even when the preceding pose was valid.
export function v177RangerStanceDrop(rig, phase, settle, feet, braceY = 0) {
  const bob = v177RangerLowerBob(phase, settle) + braceY;
  let minDrop = 0;
  let maxDrop = Infinity;
  for (let i = 0; i < rig.legs.length; i++) {
    const leg = rig.legs[i];
    const horizontal = Math.abs(feet[i][0] - leg.hip[0]);
    const vertical = feet[i][1] - (leg.hip[1] + bob);
    const extension = leg.upperLength + leg.lowerLength;
    const fold = Math.abs(leg.upperLength - leg.lowerLength) + .001;
    const reach = extension - .001;
    if (horizontal >= reach) return null;
    const maxVertical = Math.sqrt(reach * reach - horizontal * horizontal);
    const minVertical = Math.sqrt(Math.max(0, fold * fold - horizontal * horizontal));
    minDrop = Math.max(minDrop, vertical - maxVertical);
    maxDrop = Math.min(maxDrop, vertical - minVertical);
  }
  return minDrop <= maxDrop ? minDrop : null;
}

export function createV177RangerLowerPose(rig) {
  const matrices={pelvis:new Float64Array(6)},meshes={};
  for(const leg of rig.legs){for(const bone of [leg.upperBone,leg.lowerBone,leg.footBone])matrices[bone]=new Float64Array(6);
    meshes[leg.name]=new Float64Array(leg.sourcePositions.length);}
  return {matrices,meshes,joints:rig.legs.map(()=>new Float64Array(6)),bob:0,phase:0,settle:1};
}
function rigid(out,ax,ay,bx,by,cx,cy,dx,dy) {
  const angle=Math.atan2(dy-cy,dx-cx)-Math.atan2(by-ay,bx-ax);
  const scale=Math.hypot(dx-cx,dy-cy)/Math.hypot(bx-ax,by-ay),c=Math.cos(angle)*scale,s=Math.sin(angle)*scale;
  out[0]=c;out[1]=s;out[2]=-s;out[3]=c;out[4]=cx-c*ax+s*ay;out[5]=cy-s*ax-c*ay;
}
export function v177RangerLowerPose(rig,phase,settle,out=createV177RangerLowerPose(rig),feet=null,braceY=0) {
  phase=cycle(phase);settle=clamp(settle);out.phase=phase;out.settle=settle;
  const gaitBob=v177RangerLowerBob(phase,settle);
  out.bob=braceY===0?gaitBob:gaitBob+braceY;
  const pelvis=out.matrices.pelvis;pelvis[0]=1;pelvis[1]=0;pelvis[2]=0;pelvis[3]=1;pelvis[4]=0;pelvis[5]=out.bob;
  for(let i=0;i<rig.legs.length;i++){
    const leg=rig.legs[i],q=cycle(phase+leg.offset),t=(q-rig.stanceFraction)/(1-rig.stanceFraction),swing=q>rig.stanceFraction;
    const dx=swing?rig.spanPx*(-.5+smooth(t)):rig.spanPx*(.5-q/rig.stanceFraction);
    const lift=swing?rig.liftPx*Math.sin(Math.PI*t)*(1-settle):0,angle=feet?.[i]?.[2]??(swing?-.16*Math.sin(Math.PI*t)*(1-settle):0);
    const hx=leg.hip[0],hy=leg.hip[1]+out.bob,ax=feet?.[i]?.[0]??leg.footCenter+dx,ay=feet?.[i]?.[1]??leg.groundAnkle-lift;
    const tx=ax-hx,ty=ay-hy,d=Math.hypot(tx,ty),a=leg.upperLength,b=leg.lowerLength;
    if(!(d>Math.abs(a-b)+1e-7&&d<a+b))throw new RangeError('Original Ranger ankle target is unreachable');
    const along=(a*a+d*d-b*b)/(2*d),h=Math.sqrt(Math.max(0,a*a-along*along)),ux=tx/d,uy=ty/d;
    const kx=hx+ux*along-uy*h*leg.bendSign,ky=hy+uy*along+ux*h*leg.bendSign;
    const joints=out.joints[i];joints[0]=hx;joints[1]=hy;joints[2]=kx;joints[3]=ky;joints[4]=ax;joints[5]=ay;
    const upper=out.matrices[leg.upperBone],lower=out.matrices[leg.lowerBone];
    rigid(upper,...leg.hip,...leg.knee,hx,hy,kx,ky);rigid(lower,...leg.knee,...leg.ankle,kx,ky,ax,ay);
    const c=Math.cos(angle),s=Math.sin(angle),foot=out.matrices[leg.footBone];foot[0]=c;foot[1]=s;foot[2]=-s;foot[3]=c;
    foot[4]=ax-c*leg.ankle[0]+s*leg.ankle[1];foot[5]=ay-s*leg.ankle[0]-c*leg.ankle[1];
    // Blend rotation/translation as before, with the authored anatomical scale
    // carried separately. Both source endpoints must reach their actual joint;
    // rotating a longer painted shin alone would leave it beyond the boot.
    const upperScale=Math.hypot(upper[0],upper[1]),lowerScale=Math.hypot(lower[0],lower[1]);
    const aa=Math.atan2(upper[1],upper[0])/2,bb=Math.atan2(lower[1],lower[0])/2,aw=Math.cos(aa),az=Math.sin(aa);
    let bw=Math.cos(bb),bz=Math.sin(bb);if(aw*bw+az*bz<0){bw=-bw;bz=-bz;}
    const vertices=out.meshes[leg.name];let previousWeight=NaN,co=0,si=0,offsetX=0,offsetY=0;
    for(let j=0;j<leg.weights.length;j++){
      const w=leg.weights[j];if(w!==previousWeight){
        const q0=aw*(1-w)+bw*w,qz=az*(1-w)+bz*w,n=Math.hypot(q0,qz),qw=q0/n,qzz=qz/n;
        const ddx=((upper[4]*aw+upper[5]*az)*(1-w)+(lower[4]*bw+lower[5]*bz)*w)*.5/n;
        const ddy=((upper[5]*aw-upper[4]*az)*(1-w)+(lower[5]*bw-lower[4]*bz)*w)*.5/n;
        const scale=upperScale*(1-w)+lowerScale*w;
        co=(qw*qw-qzz*qzz)*scale;si=2*qw*qzz*scale;offsetX=2*(ddx*qw-ddy*qzz);offsetY=2*(ddx*qzz+ddy*qw);previousWeight=w;
      }
      const x=leg.sourcePositions[j*2],y=leg.sourcePositions[j*2+1];vertices[j*2]=co*x-si*y+offsetX;vertices[j*2+1]=si*x+co*y+offsetY;
    }
  }
  return out;
}
